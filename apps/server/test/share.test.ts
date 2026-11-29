/** 여행 공유: 휴대폰 원장 올리기·받기, 동행자 초대 코드. */
import { describe, expect, it } from 'vitest';
import { TripLedger, buildTrip, rebaseOnServer, sampleFxRates, toDeviceState, toServerState, type LedgerState } from '@travel-one/core';
import { buildApp } from '../src/app.js';
import { MemoryStore } from '../src/store.js';

const NOW = () => '2027-01-21T12:00:00+09:00';
let k = 0;
const make = (store = new MemoryStore()) => buildApp({ store, now: NOW, authSecret: 'test-secret-test-secret-test-secret-0123' });

function client(app: ReturnType<typeof buildApp>, user: string) {
  return async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { authorization: `Bearer dev-${user}`, ...headers };
    if (method !== 'GET') h['idempotency-key'] = `sh${++k}`;
    const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers: h });
    return { status: res.statusCode, body: res.body ? res.json() : null, headers: res.headers };
  };
}

/** 휴대폰에서 만든 여행 (나 = 'me', 동행자 민지는 이름만). */
function deviceTrip() {
  const { trip, budget } = buildTrip({ destinations: ['JP'], startDate: '2027-01-20', endDate: '2027-01-23', userId: 'me', companions: ['민지'], totalBudget: 1_000_000, tripId: 'trip-abc123' });
  const l = new TripLedger({ trip, budget, userId: 'me', fx: sampleFxRates(), now: NOW });
  l.ingest({ source: 'manual', kind: 'purchase', merchantName: '라멘', amount: 2000, currency: 'JPY', occurredAt: NOW(), payerId: 'me-m1', shared: true });
  return l;
}

describe('여행 공유', () => {
  it('올리기 → 초대 코드 → 민지 자리로 참여 → 서로 받기, 충돌은 409', async () => {
    const store = new MemoryStore();
    const app = make(store);
    const son = client(app, 'son');
    const minji = client(app, 'minji');
    const stranger = client(app, 'x');
    const dev = deviceTrip();

    const up = await son('PUT', '/trips/trip-abc123/state', { state: toServerState(dev.exportState(), 'son') });
    expect(up.status).toBe(201);
    expect(up.body.version).toBe(1);
    expect((await stranger('GET', '/trips/trip-abc123/state')).status).toBe(403);

    const inv = await son('POST', '/trips/trip-abc123/invites', { memberId: 'me-m1' });
    expect(inv.status).toBe(201);
    expect(inv.body.code).toMatch(/^[A-Z2-9]{8}$/);
    // 같은 자리에 다시 만들면 같은 코드
    expect((await son('POST', '/trips/trip-abc123/invites', { memberId: 'me-m1' })).body.code).toBe(inv.body.code);

    const peek = await minji('GET', `/invites/${inv.body.code.toLowerCase().slice(0, 4)}-${inv.body.code.slice(4)}`);
    expect(peek.body).toMatchObject({ tripId: 'trip-abc123', name: '일본 3박 4일', memberName: '민지' });
    expect((await minji('POST', `/invites/${inv.body.code}/accept`)).body).toEqual({ tripId: 'trip-abc123', joined: true });
    expect((await stranger('POST', `/invites/${inv.body.code}/accept`)).status).toBe(404);

    // 민지가 받으면 민지 자리의 결제가 민지 것이다
    const got = await minji('GET', '/trips/trip-abc123/state');
    expect(got.body.version).toBe(3);
    const mState = toDeviceState(got.body.state as LedgerState, 'minji');
    expect(mState.trip.members.map((m) => m.id)).toEqual(['son', 'me']);
    expect(mState.transactions[0].payerId).toBe('me');
    expect((await minji('GET', '/me')).body.trips.map((t: any) => t.tripId)).toEqual(['trip-abc123']);
    expect((await minji('GET', '/trips/trip-abc123/state', undefined, { 'if-none-match': '"3"' })).status).toBe(304);

    // 민지가 결제 하나 올림
    const mLedger = TripLedger.fromState(mState, { fx: sampleFxRates(), now: NOW });
    mLedger.ingest({ source: 'manual', kind: 'purchase', merchantName: '스시', amount: 5000, currency: 'JPY', occurredAt: NOW(), shared: true });
    expect((await minji('PUT', '/trips/trip-abc123/state', { state: toServerState(mLedger.exportState(), 'minji') }, { 'if-match': '3' })).body.version).toBe(4);

    // 손은 옛 version(1)으로 올림 → 409와 서버 상태 → 손의 새 결제만 다시 넣고 올림
    const sonSig = { source: 'manual' as const, kind: 'purchase' as const, merchantName: '편의점', amount: 800, currency: 'JPY', occurredAt: NOW() };
    dev.ingest(sonSig);
    const c = await son('PUT', '/trips/trip-abc123/state', { state: toServerState(dev.exportState(), 'son') }, { 'if-match': '1' });
    expect(c.status).toBe(409);
    expect(c.body.version).toBe(4);
    const { ledger: rebased, reapplied } = rebaseOnServer(toDeviceState(c.body.state, 'son', dev.exportState()), [sonSig], { fx: sampleFxRates(), now: NOW });
    expect(reapplied).toBe(1);
    const ok = await son('PUT', '/trips/trip-abc123/state', { state: toServerState(rebased.exportState(), 'son') }, { 'if-match': '4' });
    expect(ok.body.version).toBe(5);
    const final = (await son('GET', '/trips/trip-abc123/state')).body.state as LedgerState;
    expect(final.transactions.map((t) => t.merchantName).sort()).toEqual(['라멘', '스시', '편의점']);

    // 손이 아주 옛 상태(민지 없음)를 올려도 민지는 빠지지 않는다
    const old = deviceTrip().exportState();
    old.trip.members = old.trip.members.filter((m) => m.id === 'me');
    await son('PUT', '/trips/trip-abc123/state', { state: toServerState(old, 'son') }, { 'if-match': '5' });
    expect((await minji('GET', '/trips/trip-abc123/state')).status).toBe(200);

    // 재시작해도 초대·참여 기록이 남는다
    const app2 = make(store);
    expect((await client(app2, 'minji')('GET', '/trips/trip-abc123/state')).body.joined).toEqual(['minji']);
    expect((await client(app2, 'x')('POST', `/invites/${inv.body.code}/accept`)).status).toBe(404);
  });

  it('잘못된 올리기는 거절', async () => {
    const app = make();
    const son = client(app, 'son');
    const st = toServerState(deviceTrip().exportState(), 'son');
    expect((await son('PUT', '/trips/trip-other/state', { state: st })).status).toBe(400);
    expect((await son('PUT', '/trips/trip-abc123/state', { state: { ...st, schemaVersion: 99 } })).status).toBe(400);
    expect((await son('PUT', '/trips/trip-abc123/state', { state: st }, { 'if-match': '3' })).status).toBe(404);
    expect((await client(app, 'x')('PUT', '/trips/trip-abc123/state', { state: st })).status).toBe(400);
    expect((await son('PUT', '/trips/trip-abc123/state', { state: { ...st, trip: { ...st.trip, password: 'x' } } })).status).toBe(400);
    expect((await son('GET', '/invites/ZZZZZZZZ')).status).toBe(404);
  });
});
