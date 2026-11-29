/**
 * 저장·로그인: 서버를 다시 켜도 데이터가 그대로인지 (메모리 저장소와 실제 PostgreSQL(PGlite) 둘 다).
 */
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { JST, TOKYO_BUDGET, TOKYO_TRIP, tokyoItinerary, tokyoScheduled } from '@travel-one/core';
import { buildApp, type AppOptions } from '../src/app.js';
import { MemoryStore, type Store } from '../src/store.js';
import { PostgresStore, fromPglite } from '../src/pgStore.js';

const SECRET = 'test-secret-test-secret-test-secret-0123';
const NOW = () => JST('2026-12-11T12:00');
let keyN = 0;

function client(app: ReturnType<typeof buildApp>, token: string) {
  return async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { authorization: `Bearer ${token}`, ...headers };
    if (method !== 'GET' && !h['idempotency-key']) h['idempotency-key'] = `s${++keyN}`;
    const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers: h });
    let body: any = res.body;
    try {
      body = res.json();
    } catch {
      /* text */
    }
    return { status: res.statusCode, body, headers: res.headers };
  };
}

const sig = (ext: string, amount: number, merchantName = '로손') => ({ source: 'notification', kind: 'auth', externalTransactionId: ext, merchantName, amount, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-11T12:00') });

const make = (store: Store, extra: AppOptions = {}) => buildApp({ store, now: NOW, authSecret: SECRET, ...extra });

async function pg() {
  const db = new PGlite();
  return { db, store: new PostgresStore(fromPglite(db as never)) };
}

const STORES: Array<[string, () => Promise<{ store: Store; db?: PGlite }>]> = [
  ['메모리', async () => ({ store: new MemoryStore() })],
  ['PostgreSQL', pg],
];

describe.each(STORES)('저장소 (%s)', (_name, mk) => {
  it('서버를 다시 켜도 여행·거래·수정·권한·계정 연결·멱등성이 그대로다', async () => {
    const { store } = await mk();
    const a1 = make(store);
    const me = client(a1, 'dev-me');
    expect((await me('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo' }, budget: TOKYO_BUDGET, itinerary: tokyoItinerary(), scheduledPayments: tokyoScheduled() })).status).toBe(201);
    const ing = await me('POST', '/trips/tokyo/signals', { signals: [sig('S1', 3000), sig('S2', 1200, '세븐일레븐')] }, { 'idempotency-key': 'ingest-1' });
    const tx = ing.body.results[0].transaction;
    expect((await me('PATCH', `/transactions/${tx.transactionId}`, { merchantName: '내가 고친 이름' }, { 'if-match': String(tx.version) })).status).toBe(200);
    expect((await me('PUT', '/me/consents', { consents: { email: false }, rawRetentionDays: 30 })).status).toBe(200);
    expect((await me('POST', '/me/connections', { connectorId: 'sample-hotel', authMethod: 'oauth2', accountLabel: 'm*@example.com', hasDeviceSecret: true })).status).toBe(201);
    const before = (await me('GET', '/trips/tokyo/budget/summary')).body;
    const feed = (await me('GET', '/trips/tokyo/changes?since=0')).body;

    // 재시작 (같은 저장소로 새 서버)
    const a2 = make(store);
    const me2 = client(a2, 'dev-me');
    expect((await me2('GET', '/trips/tokyo/budget/summary')).body).toEqual(before);
    const list = (await me2('GET', '/trips/tokyo/transactions')).body;
    expect(list.count).toBe(2);
    expect(list.items.find((t: any) => t.transactionId === tx.transactionId).effectiveMerchantName).toBe('내가 고친 이름');
    expect((await me2('GET', `/transactions/${tx.transactionId}/revisions`)).body.items.length).toBeGreaterThan(1);
    const c = (await me2('GET', '/me/consents')).body;
    expect(c.consents.email).toBe(false);
    expect(c.rawRetentionDays).toBe(30);
    expect((await me2('GET', '/me/connections')).body.items).toHaveLength(1);
    // 같은 멱등성 키 → 저장된 응답을 그대로 돌려줌
    const replay = await me2('POST', '/trips/tokyo/signals', { signals: [sig('S1', 3000), sig('S2', 1200, '세븐일레븐')] }, { 'idempotency-key': 'ingest-1' });
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body).toEqual(ing.body);
    // 같은 알림은 재시작 뒤에도 중복으로 버린다
    expect((await me2('POST', '/trips/tokyo/signals', { signals: [sig('S1', 3000)] })).body.results[0].action).toBe('dropped_duplicate_signal');
    // 새 거래 id는 겹치지 않고, 변경 피드도 이어진다
    const n = (await me2('POST', '/trips/tokyo/signals', { signals: [sig('S3', 500, '패밀리마트')] })).body.results[0].transaction;
    expect(list.items.map((t: any) => t.transactionId)).not.toContain(n.transactionId);
    const feed2 = (await me2('GET', `/trips/tokyo/changes?since=${feed.seq}`)).body;
    expect(feed2.seq).toBeGreaterThan(feed.seq);
    expect(feed2.items.map((t: any) => t.transactionId)).toContain(n.transactionId);
    // 동행자 화면: 다른 멤버도 그대로 본다
    expect((await client(a2, 'dev-minji')('GET', '/trips/tokyo/settlement')).status).toBe(200);
    await a2.close();
  });

  it('다른 서버 인스턴스가 먼저 저장했으면 409로 알리고 메모리를 되돌린다', async () => {
    const { store } = await mk();
    const a1 = make(store);
    expect((await client(a1, 'dev-me')('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo' }, budget: TOKYO_BUDGET })).status).toBe(201);
    const a2 = make(store);
    await a2.ready();
    expect((await client(a1, 'dev-me')('POST', '/trips/tokyo/signals', { signals: [sig('C1', 3000)] })).status).toBe(200);
    // a2는 오래된 version을 들고 있다
    const r = await client(a2, 'dev-me')('POST', '/trips/tokyo/signals', { signals: [sig('C2', 4000)] });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('store_conflict');
    // 되돌린 뒤에는 최신 상태(C1 포함)로 다시 쓸 수 있다
    const again = await client(a2, 'dev-me')('POST', '/trips/tokyo/signals', { signals: [sig('C2', 4000)] });
    expect(again.status).toBe(200);
    expect((await client(a2, 'dev-me')('GET', '/trips/tokyo/transactions')).body.count).toBe(2);
  });
});

describe('PostgreSQL 스키마', () => {
  it('거래는 조회용 테이블에도 펼쳐 저장되고, 비밀번호·토큰 원문 컬럼은 없다', async () => {
    const { db, store } = await pg();
    const app = make(store);
    const me = client(app, 'dev-me');
    await me('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo' }, budget: TOKYO_BUDGET });
    await me('POST', '/trips/tokyo/signals', { signals: [sig('P1', 3000)] });
    const rows = (await db.query<any>('SELECT trip_id, original_amount, original_currency, estimated_base_amount, payment_status FROM "transaction"')).rows;
    expect(rows).toEqual([{ trip_id: 'tokyo', original_amount: 3000, original_currency: 'JPY', estimated_base_amount: 27_338, payment_status: 'authorized' }]);
    const members = (await db.query<any>('SELECT user_id FROM trip_member ORDER BY user_id')).rows.map((r) => r.user_id);
    expect(members.length).toBeGreaterThan(0);
    const cols = (await db.query<any>("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public'")).rows.map((r) => `${r.table_name}.${r.column_name}`);
    // 해시(password_hash)와 '기기에 비밀값이 있음' 표시(boolean)뿐
    expect(cols.filter((c) => /password|token|secret/i.test(c)).sort()).toEqual(['app_user.password_hash', 'service_connection.has_device_secret']);
    expect((await db.query<any>("SELECT data_type FROM information_schema.columns WHERE table_name='service_connection' AND column_name='has_device_secret'")).rows[0].data_type).toBe('boolean');
    // 삭제 후 전체 삭제(wipe)하면 테이블에서도 지워진다
    await me('DELETE', '/trips/tokyo/payment-data');
    expect((await db.query('SELECT 1 FROM "transaction"')).rows).toHaveLength(0);
    // 마이그레이션은 두 번 돌려도 안전
    await new PostgresStore(fromPglite(db as never)).init();
  });

  it('저장에 실패하면 503을 돌려주고 응답하지 않은 변경은 남기지 않는다', async () => {
    const store = new MemoryStore();
    const app = make(store);
    const me = client(app, 'dev-me');
    await me('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo' }, budget: TOKYO_BUDGET });
    store.failNextCommit = true;
    const r = await me('POST', '/trips/tokyo/signals', { signals: [sig('F1', 3000)] });
    expect(r.status).toBe(503);
    expect((await me('GET', '/trips/tokyo/transactions')).body.count).toBe(0);
    // 다시 보내면 정상 반영
    expect((await me('POST', '/trips/tokyo/signals', { signals: [sig('F1', 3000)] })).body.results[0].action).toBe('created');
  });
});

describe('로그인', () => {
  const signup = (app: ReturnType<typeof buildApp>, body: object) => app.inject({ method: 'POST', url: '/api/v1/auth/signup', payload: body as never });
  const login = (app: ReturnType<typeof buildApp>, body: object) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body as never });
  const refresh = (app: ReturnType<typeof buildApp>, refreshToken: string) => app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken } });

  it('가입 → 받은 토큰으로 여행 만들기 → 재시작 후에도 로그인·여행 유지 (PostgreSQL)', async () => {
    const { db, store } = await pg();
    const a1 = make(store, { allowDevTokens: false });
    const s = await signup(a1, { email: 'Son@Example.com', password: 'correct horse', name: '손' });
    expect(s.statusCode).toBe(201);
    const { accessToken, refreshToken, user } = s.json();
    expect(user.email).toBe('son@example.com');
    const api = client(a1, accessToken);
    expect((await api('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo', members: [] }, budget: TOKYO_BUDGET })).status).toBe(201);
    expect((await api('GET', '/me')).body.trips.map((t: any) => t.tripId)).toEqual(['tokyo']);

    // 원문 비밀번호·리프레시 토큰은 DB 어디에도 없다
    const dump = JSON.stringify([(await db.query('SELECT * FROM app_user')).rows, (await db.query('SELECT * FROM auth_session')).rows]);
    expect(dump).not.toContain('correct horse');
    expect(dump).not.toContain(refreshToken);

    const a2 = make(store, { allowDevTokens: false });
    expect((await client(a2, accessToken)('GET', '/me')).body.user.id).toBe(user.id);
    const l = await login(a2, { email: 'son@example.com', password: 'correct horse' });
    expect(l.statusCode).toBe(200);
    expect((await client(a2, l.json().accessToken)('GET', '/trips/tokyo/budget/summary')).status).toBe(200);
  });

  it('입력 검사·중복 가입·틀린 비밀번호·잠금', async () => {
    const app = make(new MemoryStore());
    expect((await signup(app, { email: 'bad', password: 'longenough' })).statusCode).toBe(400);
    expect((await signup(app, { email: 'a@b.co', password: 'short' })).statusCode).toBe(400);
    expect((await signup(app, { email: 'a@b.co', password: 'longenough' })).statusCode).toBe(201);
    expect((await signup(app, { email: 'A@b.co', password: 'longenough' })).statusCode).toBe(409);
    // 없는 이메일과 틀린 비밀번호는 같은 답
    const nobody = await login(app, { email: 'x@b.co', password: 'longenough' });
    const wrong = await login(app, { email: 'a@b.co', password: 'wrongwrong' });
    expect(nobody.statusCode).toBe(401);
    expect(wrong.json()).toEqual(nobody.json());
    for (let i = 0; i < 4; i++) await login(app, { email: 'a@b.co', password: 'wrongwrong' });
    expect((await login(app, { email: 'a@b.co', password: 'longenough' })).statusCode).toBe(429);
  });

  it('리프레시 토큰은 한 번만 쓰이고, 재사용하면 그 사용자의 모든 세션을 끊는다', async () => {
    const app = make(new MemoryStore());
    const first = (await signup(app, { email: 'r@b.co', password: 'longenough' })).json();
    const second = await refresh(app, first.refreshToken);
    expect(second.statusCode).toBe(200);
    const next = second.json();
    expect(next.refreshToken).not.toBe(first.refreshToken);
    // 옛 토큰 재사용 → 거부 + 새 토큰도 무효
    expect((await refresh(app, first.refreshToken)).statusCode).toBe(401);
    expect((await refresh(app, next.refreshToken)).statusCode).toBe(401);
    // 로그아웃한 토큰도 무효
    const again = (await login(app, { email: 'r@b.co', password: 'longenough' })).json();
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', payload: { refreshToken: again.refreshToken } })).statusCode).toBe(204);
    expect((await refresh(app, again.refreshToken)).statusCode).toBe(401);
  });

  it('위조·만료된 토큰은 401, 운영 모드에서는 개발용 dev- 토큰을 받지 않는다', async () => {
    let t = JST('2026-12-11T12:00');
    const app = buildApp({ store: new MemoryStore(), authSecret: SECRET, allowDevTokens: false, now: () => t });
    const { accessToken } = (await signup(app, { email: 't@b.co', password: 'longenough' })).json();
    expect((await client(app, accessToken)('GET', '/me')).status).toBe(200);
    const [h, b] = accessToken.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b, 'base64url').toString()), sub: 'someone-else' })).toString('base64url')}.${accessToken.split('.')[2]}`;
    expect((await client(app, forged)('GET', '/me')).status).toBe(401);
    expect((await client(app, 'dev-me')('GET', '/me')).status).toBe(401);
    t = JST('2026-12-11T12:16'); // 15분 지남
    expect((await client(app, accessToken)('GET', '/me')).status).toBe(401);
  });
});

describe('CORS (웹 미리보기)', () => {
  it('허용한 출처만 응답 헤더를 받고, 사전 요청은 로그인 없이 204', async () => {
    const app = make(new MemoryStore(), { corsOrigins: ['http://localhost:8081'] });
    const ok = await app.inject({ method: 'OPTIONS', url: '/api/v1/auth/login', headers: { origin: 'http://localhost:8081', 'access-control-request-method': 'POST' } });
    expect(ok.statusCode).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:8081');
    const other = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { origin: 'https://evil.example', authorization: 'Bearer dev-me' } });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});
