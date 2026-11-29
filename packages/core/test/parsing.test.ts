import { describe, expect, it } from 'vitest';
import { PiiRedactor, SignalParser, SimulatedAdapter, createTokyoLedger, isSourceAvailable, jaroWinkler, merchantKey, redactText, toCSV } from '../src/index.js';

describe('SignalParser (기기 내 알림 분석)', () => {
  const p = new SignalParser();
  const ctx = { source: 'notification' as const, receivedAt: '2026-12-11T03:01:00Z' };

  it('해외 승인 알림', () => {
    const r = p.parse('[신한카드] 1234 승인 홍*동 JPY 3,000 12/11 12:00 로손신주쿠점 누적 1,234,000원', ctx);
    expect(r.signal).toMatchObject({ kind: 'auth', currency: 'JPY', amount: 3000, maskedCard: '1234', merchantName: '로손신주쿠점', occurredAt: '2026-12-11T12:00:00+09:00' });
    expect(r.confidence).toBe(1);
  });

  it('원화 취소 알림', () => {
    const r = p.parse('KB국민카드(5678) 승인취소 45,000원 12/11 13:20 스타벅스', ctx);
    expect(r.signal).toMatchObject({ kind: 'cancel', currency: 'KRW', amount: 45000, maskedCard: '5678' });
  });

  it('USD 소수 금액은 센트 단위 정수로', () => {
    const r = p.parse('카드 9876 승인 USD 12.50 12/11 09:00 Blue Bottle', ctx);
    expect(r.signal!.amount).toBe(1250);
  });

  it('금액이 없으면 신호를 만들지 않는다', () => {
    expect(p.parse('카드사 이벤트 안내', ctx).signal).toBeNull();
  });

  it('카드·시각이 없으면 신뢰도가 낮아진다', () => {
    const r = p.parse('¥1,200 결제 이치란', ctx);
    expect(r.confidence).toBeLessThan(1);
  });
});

describe('PiiRedactor (보안 정책)', () => {
  it('전체 카드번호·CVC·전화번호·이메일 제거', () => {
    const s = redactText('카드 4111-1111-1111-1234 CVC 123 010-1234-5678 a@b.com');
    expect(s).not.toMatch(/4111/);
    expect(s).toContain('[CARD•1234]');
    expect(s).toContain('[CVC]');
    expect(s).toContain('[PHONE]');
    expect(s).toContain('[EMAIL]');
  });

  it('금지 필드는 신호에서 버리고 카드는 끝 4자리만', () => {
    const r = new PiiRedactor();
    const sig = r.redactSignal({ source: 'manual', kind: 'purchase', merchantName: 'x', amount: 1, currency: 'KRW', occurredAt: '2026-12-11T00:00:00Z', maskedCard: '4111111111111234', cvc: '123' } as never);
    expect(sig).not.toHaveProperty('cvc');
    expect(sig.maskedCard).toBe('1234');
    expect(r.findForbidden({ cardNumber: '4111111111111111' })).toContain('cardNumber');
  });

  it('CSV 내보내기에 카드번호가 남지 않는다', () => {
    const l = createTokyoLedger();
    l.ingest({ source: 'notification', kind: 'auth', merchantName: '가게 4111 1111 1111 1234', amount: 100, currency: 'JPY', maskedCard: '1234', occurredAt: '2026-12-11T03:00:00Z' });
    expect(toCSV(l)).not.toMatch(/4111 1111/);
  });
});

describe('정규화', () => {
  it('가맹점 비교 키', () => {
    expect(merchantKey('PAYPAL *Lawson Co., Ltd.')).toBe('lawson');
    expect(merchantKey('株式会社ローソン')).toBe('ローソン');
  });
  it('Jaro-Winkler', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 2);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
  });
});

describe('PaymentSourceAdapter', () => {
  it('iOS는 타 앱 알림·문자를 지원하지 않는다', () => {
    expect(isSourceAvailable('notification', 'android')).toBe(true);
    expect(isSourceAvailable('notification', 'ios')).toBe(false);
    expect(isSourceAvailable('sms', 'ios')).toBe(false);
    expect(isSourceAvailable('receipt', 'ios')).toBe(true);
  });

  it('SimulatedAdapter 이벤트가 원장으로 들어가고, 철회 후에는 버려진다', async () => {
    const l = createTokyoLedger();
    const a = new SimulatedAdapter('notification');
    await a.requestPermission();
    a.start((s) => l.ingest(s));
    a.emit({ kind: 'auth', externalTransactionId: 'S1', merchantName: '카페', amount: 500, currency: 'JPY', occurredAt: '2026-12-11T03:00:00Z' });
    await a.revoke();
    expect(a.emit({ kind: 'auth', externalTransactionId: 'S2', merchantName: '카페', amount: 500, currency: 'JPY', occurredAt: '2026-12-11T03:10:00Z' })).toBe(false);
    expect(l.list()).toHaveLength(1);
  });
});
