/** 영구 저장: exportState → JSON → fromState 왕복 후에도 똑같이 동작해야 한다. */
import { describe, expect, it } from 'vitest';
import { JST, StaticFxRates, TripLedger, createTokyoLedger, type PaymentSignal } from '../src/index.js';

const notif = (ext: string, amount: number, merchantName = '로손 신주쿠점'): PaymentSignal => ({
  source: 'notification',
  kind: 'auth',
  externalTransactionId: ext,
  merchantName,
  amount,
  currency: 'JPY',
  maskedCard: '1234',
  occurredAt: JST('2026-12-11T12:00'),
});

const reload = (l: TripLedger) => TripLedger.fromState(JSON.parse(JSON.stringify(l.exportState())), { fx: new StaticFxRates({ 'JPY/KRW': 9.0 }), now: () => l.now() });

describe('원장 저장·복원', () => {
  it('예산·거래·지갑·이력이 그대로 복원된다', () => {
    const l = createTokyoLedger({ seed: true });
    l.ingest(notif('P1', 3000));
    const t = l.list()[0];
    l.edit(t.transactionId, { merchantName: '내가 고친 이름' }, t.version);
    const r = reload(l);
    expect(r.summary()).toEqual(l.summary());
    expect(r.list({ includeDeleted: true })).toEqual(l.list({ includeDeleted: true }));
    expect(r.wallets.list()).toEqual(l.wallets.list());
    expect(r.get(t.transactionId).revisions.length).toBe(l.get(t.transactionId).revisions.length);
    expect(r.consentList()).toEqual(l.consentList());
  });

  it('복원 후에도 같은 알림은 중복으로 버리고, 거래 id는 이어서 붙는다', () => {
    const l = createTokyoLedger();
    const first = l.ingest(notif('P2', 1200)).transaction!;
    const r = reload(l);
    expect(r.ingest(notif('P2', 1200)).action).toBe('dropped_duplicate_signal');
    const next = r.ingest(notif('P3', 500, '세븐일레븐')).transaction!;
    expect(next.transactionId).not.toBe(first.transactionId);
    expect(r.list()).toHaveLength(2);
  });

  it('승인보다 먼저 온 취소 신호도 저장됐다가 승인이 오면 적용된다', () => {
    const l = createTokyoLedger();
    expect(l.ingest({ ...notif('P4', 2000), kind: 'cancel' }).action).toBe('deferred');
    const r = reload(l);
    r.ingest(notif('P4', 2000));
    expect(r.list({ includeDeleted: true }).find((t) => t.externalTransactionId === 'P4')?.paymentStatus).toBe('voided');
  });

  it('모르는 저장 형식은 거부한다', () => {
    const s = createTokyoLedger().exportState();
    expect(() => TripLedger.fromState({ ...s, schemaVersion: 99 }, { fx: new StaticFxRates({}) })).toThrow();
  });
});

describe('계정 연결 기록 복원', () => {
  it('비밀값 없이 연결 기록만 되살리고, 새 연결 id는 겹치지 않는다', async () => {
    const { ConnectionRegistry, InMemorySecretStore, SAMPLE_CONNECTORS } = await import('../src/index.js');
    const secrets = new InMemorySecretStore();
    const r1 = new ConnectionRegistry(secrets, 'me');
    for (const c of SAMPLE_CONNECTORS) r1.register(c);
    const c1 = await r1.connect('sample-rail', { method: 'api_token', token: 'tok' }, '토큰');
    const saved = JSON.parse(JSON.stringify(r1.list()));
    expect(JSON.stringify(saved)).not.toContain('tok"');
    const r2 = new ConnectionRegistry(secrets, 'me');
    for (const c of SAMPLE_CONNECTORS) r2.register(c);
    r2.restore(saved);
    expect(r2.list()).toEqual(r1.list());
    const c2 = await r2.connect('sample-hotel', { method: 'link_only' }, '바로가기');
    expect(c2.connectionId).not.toBe(c1.connectionId);
    expect(() => r2.restore([{ ...saved[0], password: 'x' }])).toThrow();
  });
});
