/** 잘못 합쳐진 결제 나누기 (서버). 모든 결제는 가상 이벤트다. */
import { describe, expect, it } from 'vitest';
import { JST, TOKYO_BUDGET, TOKYO_TRIP } from '@travel-one/core';
import { buildApp } from '../src/app.js';
import { MemoryStore } from '../src/store.js';

let n = 0;
describe('결제 나누기', () => {
  it('합쳐진 영수증을 떼면 새 거래가 생기고, 다시 켜도 남는다', async () => {
    const store = new MemoryStore();
    const mk = () => buildApp({ store, now: () => JST('2026-12-11T12:00'), authSecret: 'x'.repeat(40) });
    let app = mk();
    const call = async (method: 'GET' | 'POST', url: string, payload?: unknown) => {
      const r = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers: { authorization: 'Bearer dev-me', ...(method === 'POST' ? { 'idempotency-key': `k${++n}` } : {}) } });
      return { status: r.statusCode, body: r.json() };
    };
    await call('POST', '/trips', { trip: { ...TOKYO_TRIP, tripId: 'tokyo' }, budget: TOKYO_BUDGET });
    await call('POST', '/trips/tokyo/signals', {
      signals: [
        { source: 'notification', kind: 'auth', externalTransactionId: 'P1', merchantName: '로손 신주쿠점', amount: 3000, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-11T12:00') },
        { source: 'receipt', kind: 'purchase', merchantName: '로손 신주쿠점', amount: 3000, currency: 'JPY', occurredAt: JST('2026-12-11T12:20'), lineItems: ['오니기리'] },
      ],
    });
    const list = (await call('GET', '/trips/tokyo/transactions')).body.items;
    expect(list).toHaveLength(1);
    const id = list[0].transactionId;
    const parts = (await call('GET', `/transactions/${id}/merged-parts`)).body.items;
    expect(parts).toEqual([expect.objectContaining({ source: 'receipt' })]);
    expect((await call('POST', `/transactions/${id}/split`, { signalId: 'nope' })).status).toBe(400);
    const r = await call('POST', `/transactions/${id}/split`, { signalId: parts[0].signalId });
    expect(r.status).toBe(201);
    expect(r.body.split.lineItems).toEqual(['오니기리']);
    expect(r.body.original.lineItems).toBeNull();
    await app.close();
    app = mk();
    expect((await call('GET', '/trips/tokyo/transactions')).body.items).toHaveLength(2);
    expect((await call('GET', `/transactions/${r.body.split.transactionId}`)).status).toBe(200);
  });
});
