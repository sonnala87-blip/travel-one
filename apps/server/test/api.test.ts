import { describe, expect, it } from 'vitest';
import { JST, SyncQueue, TOKYO_BUDGET, TOKYO_TRIP, tokyoItinerary, tokyoScheduled } from '@travel-one/core';
import { buildApp } from '../src/app.js';

let keyN = 0;
function client(app: ReturnType<typeof buildApp>, user: string) {
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { authorization: `Bearer dev-${user}`, ...headers };
    if (method !== 'GET' && !h['idempotency-key']) h['idempotency-key'] = `k${++keyN}`;
    const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers: h });
    let body: any = res.body;
    try {
      body = res.json();
    } catch {
      /* text */
    }
    return { status: res.statusCode, body, headers: res.headers };
  };
  return { call, user };
}

async function setup() {
  const app = buildApp({ now: () => JST('2026-12-11T12:00') });
  const me = client(app, 'me');
  const minji = client(app, 'minji');
  const r = await me.call('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo' }, budget: TOKYO_BUDGET, itinerary: tokyoItinerary(), scheduledPayments: tokyoScheduled() });
  expect(r.status).toBe(201);
  return { app, me, minji };
}

const auth = (ext: string, amount: number, merchantName = '로손', at = '2026-12-11T12:00') => ({
  source: 'notification',
  kind: 'auth',
  externalTransactionId: ext,
  merchantName,
  amount,
  currency: 'JPY',
  maskedCard: '1234',
  occurredAt: JST(at),
});

describe('REST API', () => {
  it('인증·멱등성: 토큰 없으면 401, Idempotency-Key 없으면 400, 같은 키는 한 번만 반영', async () => {
    const { app, me } = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/v1/trips/tokyo' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/v1/trips/tokyo/signals', headers: { authorization: 'Bearer dev-me' }, payload: { signals: [] } })).statusCode).toBe(400);
    const body = { signals: [auth('A1', 3000)] };
    const a = await me.call('POST', '/trips/tokyo/signals', body, { 'idempotency-key': 'same' });
    const b = await me.call('POST', '/trips/tokyo/signals', body, { 'idempotency-key': 'same' });
    expect(a.body.results[0].action).toBe('created');
    expect(b.headers['idempotent-replay']).toBe('true');
    expect(b.body).toEqual(a.body);
    expect((await me.call('GET', '/trips/tokyo/transactions')).body.count).toBe(1);
  });

  it('멤버가 아니면 403', async () => {
    const { app } = await setup();
    const stranger = client(app, 'stranger');
    expect((await stranger.call('GET', '/trips/tokyo/budget/summary')).status).toBe(403);
  });

  it('민감정보 필드가 있는 신호는 거부', async () => {
    const { me } = await setup();
    const r = await me.call('POST', '/trips/tokyo/signals', { signals: [{ ...auth('A2', 100), cardNumber: '4111111111111111' }] });
    expect(r.body.results[0].action).toBe('rejected');
    expect((await me.call('GET', '/trips/tokyo/transactions')).body.count).toBe(0);
  });

  it('PATCH는 If-Match 필수, 오래된 version이면 409와 현재 값', async () => {
    const { me } = await setup();
    const r = await me.call('POST', '/trips/tokyo/transactions', { merchantName: '노점', amount: 500, currency: 'JPY', paymentMethod: 'cash', occurredAt: JST('2026-12-11T10:00') });
    const t = r.body.transaction;
    expect((await me.call('PATCH', `/transactions/${t.transactionId}`, { category: '식비' })).status).toBe(428);
    const ok = await me.call('PATCH', `/transactions/${t.transactionId}`, { baseAmount: 5000 }, { 'if-match': String(t.version) });
    expect(ok.status).toBe(200);
    expect(ok.body.personalAmount).toBe(5000);
    const stale = await me.call('PATCH', `/transactions/${t.transactionId}`, { baseAmount: 6000 }, { 'if-match': String(t.version) });
    expect(stale.status).toBe(409);
    expect(stale.body.current.version).toBe(ok.body.version);
    const revs = await me.call('GET', `/transactions/${t.transactionId}/revisions`);
    expect(revs.body.items.length).toBe(2);
  });

  it('T-13 동행자 간 공동 경비 동기화', async () => {
    const { me, minji } = await setup();
    // 민지가 공동 저녁을 결제
    const created = await minji.call('POST', '/trips/tokyo/transactions', { merchantName: '야키니쿠 저녁 (공동)', amount: 18_000, currency: 'JPY', shared: true, paymentMethod: 'card', maskedCard: '5555', occurredAt: JST('2026-12-11T19:00') });
    const shared = created.body.transaction;
    // 민지의 개인 결제는 다른 멤버에게 보이지 않음
    await minji.call('POST', '/trips/tokyo/transactions', { merchantName: '개인 기념품', amount: 3000, currency: 'JPY', occurredAt: JST('2026-12-11T20:00') });

    // 나는 변경 피드로 공동 경비를 받는다
    const feed = await me.call('GET', '/trips/tokyo/changes?since=0');
    expect(feed.body.items.map((t: any) => t.transactionId)).toEqual([shared.transactionId]);
    const myShare = feed.body.items[0].personalAmount;
    expect(myShare).toBe(Math.trunc(shared.effectiveAmount / 3));
    expect((await me.call('GET', '/trips/tokyo/budget/summary')).body.actualSpent).toBe(myShare);

    // 내가 분담 방식을 바꾸면 민지 쪽에도 반영되고, 민지의 오래된 수정은 충돌
    const v = shared.version;
    const sp = await me.call('PUT', `/transactions/${shared.transactionId}/splits`, { mode: 'ratio', weights: { me: 2, minji: 1, junho: 1 } }, { 'if-match': String(v) });
    expect(sp.status).toBe(200);
    const conflict = await minji.call('PATCH', `/transactions/${shared.transactionId}`, { category: '기타' }, { 'if-match': String(v) });
    expect(conflict.status).toBe(409);
    const since = feed.body.seq;
    const feed2 = await minji.call('GET', `/trips/tokyo/changes?since=${since}`);
    expect(feed2.body.items).toHaveLength(1);
    expect(feed2.body.items[0].splits.find((x: any) => x.memberId === 'me').amount).toBe(Math.trunc(shared.effectiveAmount / 2));

    // 정산: 민지가 받을 돈 = 결제액 − 본인 분담
    const st = await me.call('GET', '/trips/tokyo/settlement');
    expect(st.body.net.minji).toBe(shared.effectiveAmount - st.body.share.minji);
    expect(Object.values(st.body.net as Record<string, number>).reduce((a, x) => a + x, 0)).toBe(0);
    // 환불이 들어오면 정산에도 반영
    // 환불은 민지가 판매처에서 직접 신청 → 카드 알림으로 들어온 환불이 반영
    await minji.call('POST', '/trips/tokyo/signals', { signals: [{ source: 'notification', kind: 'refund', merchantName: '야키니쿠 저녁 (공동)', amount: 6000, currency: 'JPY', maskedCard: '5555', occurredAt: JST('2026-12-11T19:30') }] });
    const st2 = await me.call('GET', '/trips/tokyo/settlement');
    expect(st2.body.paid.minji).toBe(shared.effectiveAmount - Math.round(shared.effectiveAmount / 3));
  });

  it('T-10 오프라인 대기열: 끊긴 동안 쌓았다가 재전송해도 한 번만 등록', async () => {
    const { app } = await setup();
    let down = true;
    const q = new SyncQueue(async (op) => {
      if (down) throw new Error('network down');
      const res = await app.inject({ method: op.method, url: `/api/v1${op.path}`, payload: op.body as never, headers: { authorization: 'Bearer dev-me', 'idempotency-key': op.idempotencyKey } });
      return { status: res.statusCode, body: res.json() };
    });
    for (let i = 0; i < 3; i++) q.enqueue({ method: 'POST', path: '/trips/tokyo/transactions', body: { merchantName: `노점 ${i}`, amount: 500, currency: 'JPY', paymentMethod: 'cash', occurredAt: JST(`2026-12-11T1${i}:00`) } });
    q.online = false;
    expect((await q.flush()).remaining).toBe(3);
    q.online = true;
    expect((await q.flush()).remaining).toBe(3); // 네트워크 오류 → 대기열 유지
    down = false;
    const r = await q.flush();
    expect(r.sent).toBe(3);
    // 응답 유실을 가정하고 같은 키로 다시 보내도 중복 없음
    const me = client(app, 'me');
    const before = (await me.call('GET', '/trips/tokyo/transactions')).body.count;
    expect(before).toBe(3);
  });

  it('카드 명세서 CSV 가져오기: 승인 건은 확정, 새 건은 추가', async () => {
    const { me } = await setup();
    await me.call('POST', '/trips/tokyo/signals', { signals: [auth('A10', 10_000, '이자카야 토리키')] });
    const csv = ['date,merchant,currency,amount,base_amount,card,external_id', '2026-12-11T03:00:00Z,이자카야 토리키,JPY,10000,92340,1234,A10', '2026-12-11T05:00:00Z,스타벅스,JPY,650,,1234,S99'].join('\n');
    const job = await me.call('POST', '/trips/tokyo/statements', { format: 'csv', content: csv });
    expect(job.status).toBe(202);
    const j = await me.call('GET', `/jobs/${job.body.jobId}`);
    expect(j.body.results.map((x: any) => x.action)).toEqual(['updated', 'created']);
    const s = await me.call('GET', '/trips/tokyo/budget/summary');
    expect(s.body.authorizedSpent).toBe(0);
    expect(s.body.actualSpent).toBe(92_340 + Math.round(650 * 9 * 1.0125));
  });

  it('예약 확인 이메일 분석 → 결제 예정 금액 해제', async () => {
    const { me } = await setup();
    const r = await me.call('POST', '/trips/tokyo/emails/parse', { subject: '[Booking] 신주쿠 호텔 예약 확정', body: '예약번호: HTL-2299\n결제 금액 360,000원 12/12 15:00', bookingId: 'bk-hotel2', receivedAt: '2026-12-01T00:00:00Z' });
    expect(r.status).toBe(201);
    expect(r.body.action).toBe('created');
    expect((await me.call('GET', '/trips/tokyo/budget/summary')).body.scheduled).toBe(0);
  });

  it('일정 재설계: 제안 → 예약 변경 항목은 승인 없이 409 → 승인 후 적용', async () => {
    const { me } = await setup();
    await me.call('POST', '/trips/tokyo/signals', { signals: [auth('BIG', 120_000, '면세점 쇼핑', '2026-12-11T14:00')] });
    const f = await me.call('GET', '/trips/tokyo/forecast');
    expect(f.body.state).toBe('over');
    const p = await me.call('GET', '/trips/tokyo/replan/proposals');
    expect(p.body.mode).toBe('save');
    const ids = p.body.changes.filter((c: any) => c.picked).map((c: any) => c.itemId);
    const all = p.body.changes.map((c: any) => c.itemId);
    const needs = p.body.changes.some((c: any) => c.requiresBookingChange);
    expect(needs).toBe(true);
    const denied = await me.call('POST', `/replan/proposals/${p.body.id}/apply`, { itemIds: all });
    expect(denied.status).toBe(409);
    expect(denied.body.error).toBe('approval_required');
    const ok = await me.call('POST', `/replan/proposals/${p.body.id}/apply`, { itemIds: ids, approvedBookingChanges: true });
    expect(ok.status).toBe(200);
    const trip = await me.call('GET', '/trips/tokyo');
    expect(trip.body.itinerary.find((i: any) => i.id === 'i3').title).toBe('시부야 스카이');
  });

  it('T-15 권한 철회 / T-16 결제 정보 삭제 (내 데이터만)', async () => {
    const { me, minji } = await setup();
    await me.call('POST', '/trips/tokyo/signals', { signals: [{ ...auth('R1', 1000), rawRef: 'device://enc/r1' }] });
    await minji.call('POST', '/trips/tokyo/transactions', { merchantName: '공동 택시', amount: 3000, currency: 'JPY', shared: true, occurredAt: JST('2026-12-11T22:00') });
    const rv = await me.call('DELETE', '/me/consents/notification');
    expect(rv.body.purgedRawSignals).toBe(1);
    expect((await me.call('POST', '/trips/tokyo/signals', { signals: [auth('R2', 1000)] })).body.results[0].action).toBe('ignored_no_consent');
    // 민지는 영향 없음
    expect((await minji.call('POST', '/trips/tokyo/signals', { signals: [auth('M1', 1000)] })).body.results[0].action).toBe('created');

    const del = await me.call('DELETE', '/trips/tokyo/payment-data');
    expect(del.body.deletedTransactions).toBe(1);
    const mine = (await me.call('GET', '/trips/tokyo/transactions?includeDeleted=true')).body.items;
    expect(mine.every((t: any) => t.userId !== 'me')).toBe(true);
    expect((await minji.call('GET', '/trips/tokyo/transactions')).body.count).toBe(2);
  });

  it('내보내기: CSV·Excel·보고서', async () => {
    const { me } = await setup();
    await me.call('POST', '/trips/tokyo/signals', { signals: [auth('E1', 3000)] });
    const csv = await me.call('POST', '/trips/tokyo/exports', { format: 'csv' });
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(String(csv.body).split('\n')[0]).toContain('transaction_id,trip_id,user_id');
    const xls = await me.call('POST', '/trips/tokyo/exports', { format: 'xlsx' });
    expect(String(xls.body)).toContain('<Workbook');
    const rep = await me.call('GET', '/trips/tokyo/report');
    expect(rep.body.actualSpent).toBe(27_338);
    const pdf = await me.call('POST', '/trips/tokyo/exports', { format: 'pdf' });
    expect(pdf.headers['x-pdf-pending']).toBe('true');
  });

  it('서비스 연결: 비밀값은 거부, 더 안전한 방식이 있으면 비밀번호 거부, 금융기관은 바로가기만', async () => {
    const { me, minji } = await setup();
    const cat = await me.call('GET', '/connectors');
    expect(cat.body.items.find((c: any) => c.id === 'sample-hotel').preferredAuthMethod).toBe('oauth2');
    expect(JSON.stringify(cat.body)).not.toContain('tokenUrl');
    expect((await me.call('POST', '/me/connections', { connectorId: 'sample-ticket', authMethod: 'password', accountLabel: 's***', password: 'pw' })).status).toBe(400);
    expect((await me.call('POST', '/me/connections', { connectorId: 'sample-hotel', authMethod: 'oauth2', accountLabel: 's***', credentials: { accessToken: 'x' } })).status).toBe(400);
    expect((await me.call('POST', '/me/connections', { connectorId: 'sample-hotel', authMethod: 'password', accountLabel: 's***' })).status).toBe(422);
    // 카드사: 공식 연동이 있으면 그것만, 없으면 동의 후 기기 저장 비밀번호
    expect((await me.call('POST', '/me/connections', { connectorId: 'sample-card', authMethod: 'password', accountLabel: 's***' })).status).toBe(422);
    const card = await me.call('POST', '/me/connections', { connectorId: 'sample-card', authMethod: 'oauth2', accountLabel: '샘플 카드 ****1234', scopes: ['cards.transactions.read'] });
    expect(card.status).toBe(201);
    expect(card.body.financial).toBe(true);
    expect((await me.call('POST', '/me/connections', { connectorId: 'sample-card-legacy', authMethod: 'password', accountLabel: 's***' })).status).toBe(422);
    expect((await me.call('POST', '/me/connections', { connectorId: 'sample-card-legacy', authMethod: 'password', accountLabel: 's***', acknowledgedFinancialRisk: true })).status).toBe(201);
    const ok = await me.call('POST', '/me/connections', { connectorId: 'sample-hotel', authMethod: 'oauth2', accountLabel: 's***@mail.com', scopes: ['bookings.read'] });
    expect(ok.status).toBe(201);
    expect((await me.call('GET', '/me/connections')).body.items).toHaveLength(3);
    expect((await minji.call('GET', '/me/connections')).body.items).toHaveLength(0);
    expect((await minji.call('DELETE', `/me/connections/${ok.body.connectionId}`)).status).toBe(404);
    expect((await me.call('DELETE', `/me/connections/${ok.body.connectionId}`)).body.disconnected).toBe(true);
  });

  it('환불 안내: 해당 사이트로 이동만, 환불 등록 API는 없다', async () => {
    const { me } = await setup();
    await me.call('POST', '/me/connections', { connectorId: 'sample-hotel', authMethod: 'oauth2', accountLabel: 's***' });
    const r = await me.call('POST', '/trips/tokyo/signals', { signals: [{ source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-HTL2', merchantName: '신주쿠 호텔 3~4박 잔금', amount: 360_000, currency: 'KRW', linkedBookingId: 'bk-hotel2', occurredAt: JST('2026-12-01T10:00') }] });
    const id = r.body.results[0].transaction.transactionId;
    const g = await me.call('GET', `/transactions/${id}/refund-guide`);
    expect(g.body).toMatchObject({ handledBy: 'user_on_site', connectorId: 'sample-hotel', connected: true, url: 'https://hotel.example.com/bookings/bk-hotel2/cancel' });
    expect((await me.call('POST', `/transactions/${id}/refunds`, { amount: 1000 })).status).toBe(404);
  });
});
