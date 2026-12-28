/** 계정 삭제: 혼자 쓰던 여행은 지우고, 같이 쓰던 여행은 내 결제만 지우고 자리를 남긴다. */
import { describe, expect, it } from 'vitest';
import { TripLedger, buildTrip, sampleFxRates, toServerState } from '@travel-one/core';
import { buildApp } from '../src/app.js';
import { MemoryStore } from '../src/store.js';

const NOW = () => '2027-01-21T12:00:00+09:00';
let k = 0;
const make = (store = new MemoryStore()) => buildApp({ store, now: NOW, authSecret: 'test-secret-test-secret-test-secret-0123' });
function client(app: ReturnType<typeof buildApp>, user: string) {
  return async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => {
    const h: Record<string, string> = { authorization: `Bearer dev-${user}` };
    if (method !== 'GET') h['idempotency-key'] = `del${++k}`;
    const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers: h });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
}
function trip(id: string) {
  const { trip, budget } = buildTrip({ destinations: ['JP'], startDate: '2027-01-20', endDate: '2027-01-23', userId: 'me', companions: ['민지'], totalBudget: 1_000_000, tripId: id });
  const l = new TripLedger({ trip, budget, userId: 'me', fx: sampleFxRates(), now: NOW });
  l.ingest({ source: 'manual', kind: 'purchase', merchantName: '라멘', amount: 2000, currency: 'JPY', occurredAt: NOW(), shared: true });
  return toServerState(l.exportState(), 'son');
}

describe('계정 삭제', () => {
  it('확인 문구가 없으면 거부', async () => {
    const app = make();
    expect((await client(app, 'son')('DELETE', '/me', {})).status).toBe(400);
  });

  it('혼자 쓰던 여행은 지우고, 같이 쓰던 여행은 내 결제만 지운다', async () => {
    const store = new MemoryStore();
    const app = make(store);
    const son = client(app, 'son');
    const minji = client(app, 'minji');
    expect((await son('PUT', '/trips/trip-solo1/state', { state: trip('trip-solo1') })).status).toBe(201);
    expect((await son('PUT', '/trips/trip-share1/state', { state: trip('trip-share1') })).status).toBe(201);
    const inv = await son('POST', '/trips/trip-share1/invites', { memberId: 'me-m1' });
    expect((await minji('POST', `/invites/${inv.body.code}/accept`)).body.joined).toBe(true);
    await minji('POST', '/trips/trip-share1/transactions', { source: 'manual', merchantName: '카페', originalAmount: 800, originalCurrency: 'JPY' });

    const del = await son('DELETE', '/me', { confirm: 'DELETE' });
    expect(del.status).toBe(200);
    expect(del.body).toMatchObject({ deleted: true, deletedTrips: 1, leftSharedTrips: 1 });
    // 혼자 쓰던 여행은 없어짐
    expect((await minji('GET', '/trips/trip-solo1/state')).status).toBe(404);
    // 같이 쓰던 여행: 민지는 계속 보고, son의 결제는 없다
    const shared = await minji('GET', '/trips/trip-share1/state');
    expect(shared.status).toBe(200);
    const txs = shared.body.state.transactions as Array<{ userId: string; deleted?: boolean }>;
    expect(txs.some((t) => t.userId === 'son')).toBe(false);
    expect((shared.body.state.trip.members as Array<{ id: string; name: string }>).find((m) => m.id === 'son')?.name).toBe('탈퇴한 동행자');
    // 저장소에도 반영
    const saved = await store.load();
    expect(saved.trips.map((t) => t.tripId)).toEqual(['trip-share1']);
  });
});
