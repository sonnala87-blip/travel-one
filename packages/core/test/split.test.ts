/** 잘못 합쳐진 결제 나누기. 모든 결제는 가상 이벤트다. */
import { describe, expect, it } from 'vitest';
import { JST, TripLedger, createTokyoLedger, sampleFxRates, type PaymentSignal } from '../src/index.js';

const notif = (ext: string, amount: number, merchantName = '로손 신주쿠점', at = '2026-12-11T12:00'): PaymentSignal => ({ source: 'notification', kind: 'auth', externalTransactionId: ext, merchantName, amount, currency: 'JPY', maskedCard: '1234', occurredAt: JST(at) });
const receipt = (amount: number, at = '2026-12-11T12:30'): PaymentSignal => ({ source: 'receipt', kind: 'purchase', merchantName: '로손 신주쿠점', amount, currency: 'JPY', occurredAt: JST(at), lineItems: ['오니기리', '녹차'] });

describe('잘못 합쳐진 결제 나누기', () => {
  it('자동으로 합쳐진 영수증을 따로 떼면 같은 금액의 결제가 하나 더 생기고 품목은 영수증 쪽으로 간다', () => {
    const l = createTokyoLedger();
    const card = l.ingest(notif('S1', 3000)).transaction!;
    const before = l.summary().actualSpent;
    expect(l.ingest(receipt(3000)).action).toBe('merged');
    expect(card.lineItems).toEqual(['오니기리', '녹차']);
    expect(l.summary().actualSpent).toBe(before);

    const parts = l.mergedParts(card.transactionId);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ source: 'receipt', mergedTransactionId: null });
    const split = l.splitMerged(card.transactionId, parts[0].signalId, { actorId: 'me' });
    expect(split.transactionId).not.toBe(card.transactionId);
    expect(split).toMatchObject({ paymentSources: ['receipt'], lineItems: ['오니기리', '녹차'], originalAmount: 3000, externalTransactionId: null });
    expect(card).toMatchObject({ paymentSources: ['notification'], lineItems: null, receiptId: null, externalTransactionId: 'S1' });
    expect(l.mergedParts(card.transactionId)).toEqual([]);
    expect(l.list().filter((t) => !t.deletedAt)).toHaveLength(2);
    expect(l.summary().actualSpent).toBeGreaterThan(before);
    expect(card.revisions.at(-1)!.message).toContain('나눔');
    // 처음 거래를 만든 신호는 나눌 수 없다
    expect(() => l.splitMerged(card.transactionId, card.signalIds[0])).toThrow();
    // 저장했다 되살려도 그대로
    const back = TripLedger.fromState(JSON.parse(JSON.stringify(l.exportState())), { fx: sampleFxRates() });
    expect(back.list().filter((t) => !t.deletedAt)).toHaveLength(2);
  });

  it('청구 확정 신호는 나누지 않는다', () => {
    const l = createTokyoLedger();
    const t = l.ingest(notif('S2', 5000, '돈키호테')).transaction!;
    l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'S2', merchantName: '돈키호테', amount: 5000, currency: 'JPY', exchangeRate: 9, occurredAt: JST('2026-12-12T00:00') });
    expect(t.signalIds).toHaveLength(2);
    expect(l.mergedParts(t.transactionId)).toEqual([]);
  });

  it('직접 합친 거래는 되살린다', () => {
    const l = createTokyoLedger();
    const a = l.ingest({ source: 'manual', kind: 'purchase', merchantName: '라멘', amount: 1200, currency: 'JPY', occurredAt: JST('2026-12-11T19:00') }).transaction!;
    const b = l.ingest({ source: 'notification', kind: 'auth', externalTransactionId: 'S3', merchantName: 'ICHIRAN SHINJUKU', amount: 1250, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-11T22:05') }).transaction!;
    const spent = () => l.summary().actualSpent;
    l.mergeManually(a.transactionId, b.transactionId, 'me');
    const merged = spent();
    expect(b.deletedAt).not.toBeNull();
    const parts = l.mergedParts(a.transactionId);
    expect(parts).toEqual([expect.objectContaining({ mergedTransactionId: b.transactionId })]);
    const back = l.splitMerged(a.transactionId, parts[0].signalId);
    expect(back.transactionId).toBe(b.transactionId);
    expect(b.deletedAt).toBeNull();
    expect(a.paymentSources).toEqual(['manual']);
    expect(a.signalIds).toHaveLength(1);
    expect(spent()).toBeGreaterThan(merged);
  });
});
