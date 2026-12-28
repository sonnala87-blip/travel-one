/** 운영자용 계정 삭제: 키 확인, 미리보기, 전체·일부 삭제, 개인정보 없는 처리 기록. */
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { TripLedger, buildTrip, sampleFxRates, toServerState } from '@travel-one/core';
import { buildApp, type AppOptions } from '../src/app.js';
import { PostgresStore, fromPglite } from '../src/pgStore.js';
import { MemoryStore, type Store } from '../src/store.js';

const KEY = 'admin-key-for-tests-only-0123456789abcdef';
const SECRET = 'test-secret-test-secret-test-secret-0123';
const NOW = () => '2027-01-21T12:00:00+09:00';
const EMAIL = 'son@example.com';
let n = 0;

const make = (store: Store, extra: AppOptions = {}) => buildApp({ store, now: NOW, authSecret: SECRET, adminKey: KEY, ...extra });
type App = ReturnType<typeof make>;
const call = async (app: App, token: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => {
  const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers: { authorization: `Bearer ${token}`, 'idempotency-key': `adm-${++n}` } });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
const admin = (app: App, url: string, payload?: unknown, key = KEY) => call(app, key, payload ? 'POST' : 'GET', `/admin${url}`, payload);

function tripState(id: string, user: string) {
  const { trip, budget } = buildTrip({ destinations: ['JP'], startDate: '2027-01-20', endDate: '2027-01-23', userId: 'me', companions: ['민지'], totalBudget: 1_000_000, tripId: id });
  const l = new TripLedger({ trip, budget, userId: 'me', fx: sampleFxRates(), now: NOW });
  l.ingest({ source: 'manual', kind: 'purchase', merchantName: '라멘', amount: 2000, currency: 'JPY', occurredAt: NOW(), shared: true });
  return toServerState(l.exportState(), user);
}

/** 혼자 쓰던 여행 1개, 민지와 같이 쓰는 여행 1개, 예약 메일 주소, 돌아보기, 계정 연결이 있는 사용자. */
async function seed(store: Store) {
  const app = make(store);
  const signup = async (email: string) => (await call(app, '', 'POST', '/auth/signup', { email, password: 'password1', name: '손' })).body;
  const son = await signup(EMAIL);
  const minji = await signup('minji@example.com');
  const s = son.accessToken as string;
  const m = minji.accessToken as string;
  for (const id of ['trip-solo', 'trip-share']) expect((await call(app, s, 'PUT', `/trips/${id}/state`, { state: tripState(id, son.user.id) })).status).toBe(201);
  const inv = await call(app, s, 'POST', '/trips/trip-share/invites', { memberId: 'me-m1' });
  expect((await call(app, m, 'POST', `/invites/${inv.body.code}/accept`)).body.joined).toBe(true);
  expect((await call(app, m, 'POST', '/trips/trip-share/transactions', { source: 'manual', merchantName: '카페', amount: 800, currency: 'JPY', occurredAt: NOW(), shared: true })).status).toBe(201);
  expect((await call(app, s, 'POST', '/me/inbox/address')).status).toBeLessThan(300);
  expect((await call(app, s, 'PUT', '/trips/trip-solo/recap', { note: '좋았다' })).status).toBe(200);
  expect((await call(app, s, 'POST', '/me/connections', { connectorId: 'sample-hotel', authMethod: 'oauth2', accountLabel: 's*@example.com', hasDeviceSecret: true })).status).toBe(201);
  return { app, sonToken: s, sonRefresh: son.refreshToken as string, sonId: son.user.id as string, minjiToken: m };
}

describe('운영자용 삭제: 키', () => {
  it('키가 없는 서버에서는 닫혀 있고, 짧은 키로는 서버가 켜지지 않는다', async () => {
    expect((await admin(make(new MemoryStore(), { adminKey: '' }), '/actions', undefined, 'x')).status).toBe(404);
    expect(() => make(new MemoryStore(), { adminKey: 'short' })).toThrow('ADMIN_KEY');
  });

  it('틀린 키와 로그인한 사용자 토큰은 거부하고, 계속 틀리면 429', async () => {
    const { app, sonToken } = await seed(new MemoryStore());
    expect((await admin(app, '/accounts/preview', { email: EMAIL }, sonToken)).status).toBe(401);
    expect((await admin(app, '/accounts/delete', { email: EMAIL, confirm: 'DELETE', parts: ['account'] }, 'dev-me')).status).toBe(401);
    let last = 0;
    for (let i = 0; i < 10; i++) last = (await admin(app, '/actions', undefined, 'wrong')).status;
    expect(last).toBe(429);
    expect((await admin(app, '/actions')).status).toBe(200);
  });
});

describe.each<[string, () => Store]>([
  ['메모리', () => new MemoryStore()],
  ['PostgreSQL', () => new PostgresStore(fromPglite(new PGlite() as never))],
])('운영자용 삭제 (%s)', (_name, mk) => {
  it('미리보기는 건수만 보여 주고 아무것도 지우지 않는다', async () => {
    const { app, sonId, sonToken } = await seed(mk());
    const p = await admin(app, '/accounts/preview', { email: ' Son@Example.com ' });
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ userId: sonId, trips: 1, sharedTrips: 1, payments: 2, inbox: 0, hasInboxAddress: true, recaps: 1, connections: 1 });
    expect(JSON.stringify(p.body)).not.toMatch(/example\.com|라멘|손/);
    expect((await call(app, sonToken, 'GET', '/trips/trip-solo/state')).status).toBe(200);
    expect((await admin(app, '/accounts/preview', { email: 'none@example.com' })).status).toBe(404);
  });

  it('확인 문구·미리보기 userId·parts가 맞지 않으면 지우지 않는다', async () => {
    const { app, sonId } = await seed(mk());
    const ok = { email: EMAIL, userId: sonId, confirm: 'DELETE', parts: ['account'] };
    expect((await admin(app, '/accounts/delete', { ...ok, confirm: '' })).status).toBe(400);
    expect((await admin(app, '/accounts/delete', { ...ok, userId: 'u_other' })).status).toBe(409);
    for (const parts of [undefined, [], ['everything'], ['account', 'inbox']]) expect((await admin(app, '/accounts/delete', { ...ok, parts })).status).toBe(400);
    expect((await admin(app, '/actions')).body.items).toEqual([]);
    expect((await admin(app, '/accounts/preview', { email: EMAIL })).status).toBe(200);
  });

  it('계정 전체 삭제: 다시 켜도 지워져 있고, 동행자 여행은 남고, 기록에 개인정보가 없다', async () => {
    const store = mk();
    const { app, sonId, sonToken, sonRefresh, minjiToken } = await seed(store);
    const del = await admin(app, '/accounts/delete', { email: EMAIL, userId: sonId, confirm: 'DELETE', parts: ['account'] });
    expect(del.status).toBe(200);
    expect(del.body.counts).toEqual({ deletedTrips: 1, leftSharedTrips: 1, payments: 2 });
    // 남아 있던 로그인으로 다시 올릴 수 없다
    expect((await call(app, sonToken, 'PUT', '/trips/trip-again/state', { state: tripState('trip-again', sonId) })).status).toBe(401);
    expect((await call(app, '', 'POST', '/auth/refresh', { refreshToken: sonRefresh })).status).toBe(401);

    const again = make(store); // 서버 재시작
    expect((await admin(again, '/accounts/preview', { email: EMAIL })).status).toBe(404);
    const shared = await call(again, minjiToken, 'GET', '/trips/trip-share/state');
    expect(shared.status).toBe(200);
    expect(shared.body.state.transactions).toHaveLength(1);
    expect(shared.body.state.trip.members.find((m: { id: string }) => m.id === sonId).name).toBe('탈퇴한 동행자');
    expect((await store.load()).trips.map((t) => t.tripId)).toEqual(['trip-share']);
    expect(await store.countUserDocs(sonId)).toBe(0);

    const log = (await admin(again, '/actions')).body.items;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ scope: ['account'], status: 'done', counts: { deletedTrips: 1 } });
    expect(JSON.stringify(log)).not.toContain(sonId);
    expect(JSON.stringify(log)).not.toContain('example.com');
  });

  it('일부 삭제: 고른 것만 지우고 계정과 나머지는 남는다', async () => {
    const store = mk();
    const { app, sonId } = await seed(store);
    const del = (parts: string[]) => admin(app, '/accounts/delete', { email: EMAIL, userId: sonId, confirm: 'DELETE', parts });
    expect((await del(['payments', 'connections'])).body.counts).toEqual({ payments: 2, connections: 1 });
    const view = async () => (await admin(make(store), '/accounts/preview', { email: EMAIL })).body;
    expect(await view()).toMatchObject({ trips: 1, sharedTrips: 1, payments: 0, connections: 0, recaps: 1, hasInboxAddress: true });
    expect((await del(['trips', 'inbox', 'recaps'])).body.counts).toEqual({ trips: 1, inbox: 0, recaps: 1 });
    expect(await view()).toMatchObject({ trips: 0, sharedTrips: 1, recaps: 0, hasInboxAddress: false });
  });
});

it('저장에 실패하면 계정이 남아 있어 다시 지울 수 있다', async () => {
  const store = new MemoryStore();
  const { app, sonId } = await seed(store);
  const body = { email: EMAIL, userId: sonId, confirm: 'DELETE', parts: ['account'] };
  store.failNextCommit = true;
  expect((await admin(app, '/accounts/delete', body)).status).toBe(500);
  expect((await admin(app, '/accounts/preview', { email: EMAIL })).body).toMatchObject({ trips: 1, sharedTrips: 1, payments: 2 });
  expect((await admin(app, '/actions')).body.items[0].status).toBe('started');
  expect((await admin(app, '/accounts/delete', body)).status).toBe(200);
});
