/**
 * v0.3 요구사항 9절 필수 테스트 (T-13 동행자 동기화는 apps/server/test에서 서버와 함께 검증).
 * 모든 결제는 가상 이벤트다.
 */
import { describe, expect, it } from 'vitest';
import { ApprovalRequiredError, BudgetForecastEngine, ItineraryReplanner, JST, createTokyoLedger, toCSV, type PaymentSignal } from '../src/index.js';

const notif = (ext: string, amount: number, merchantName = '로손 신주쿠점', at = '2026-12-11T12:00', card = '1234'): PaymentSignal => ({
  source: 'notification',
  kind: 'auth',
  externalTransactionId: ext,
  merchantName,
  amount,
  currency: 'JPY',
  maskedCard: card,
  occurredAt: JST(at),
});

describe('필수 테스트', () => {
  it('T-01 동일 결제 알림 중복 수신 → 한 건만 반영', () => {
    const l = createTokyoLedger();
    expect(l.ingest(notif('X1', 3000)).action).toBe('created');
    expect(l.ingest(notif('X1', 3000)).action).toBe('dropped_duplicate_signal');
    // 원문은 다르지만 같은 거래 ID로 다시 온 알림(앱 재설치 등)은 병합된다.
    expect(l.ingest({ ...notif('X1', 3000), rawHash: 'other' }).action).toBe('merged');
    expect(l.list()).toHaveLength(1);
    expect(l.summary().actualSpent).toBe(27_338); // 3000 × 9.0 × 1.0125
  });

  it('T-02 카드 승인 후 실제 청구 금액 변경', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X2', 10_000, '규동 체인'));
    expect(l.summary().authorizedSpent).toBe(91_125);
    // 팁 포함으로 청구 금액이 바뀌고 환율도 확정
    const r = l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'X2', merchantName: '규동 체인', amount: 11_000, currency: 'JPY', exchangeRate: 9.12, occurredAt: JST('2026-12-13T00:00') });
    const t = r.transaction!;
    expect(t.paymentStatus).toBe('captured');
    expect(t.originalAmount).toBe(11_000);
    expect(t.confirmedBaseAmount).toBe(Math.round(11_000 * 9.12 * 1.0125));
    const s = l.summary();
    expect(s.actualSpent).toBe(t.confirmedBaseAmount); // 승인·확정 중복 합산 없음
    expect(s.authorizedSpent).toBe(0);
    expect(s.confirmedSpent).toBe(t.confirmedBaseAmount);
  });

  it('T-03 전체 결제 취소 (승인 단계 / 매입 후)', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X3', 5000));
    const r = l.ingest({ ...notif('X3', 5000, '로손', '2026-12-11T12:05'), kind: 'cancel' });
    expect(r.action).toBe('voided');
    expect(l.summary().actualSpent).toBe(0);

    l.ingest(notif('X3b', 4000, '돈키호테'));
    l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'X3b', merchantName: '돈키호테', amount: 4000, currency: 'JPY', exchangeRate: 9.1, occurredAt: JST('2026-12-12T00:00') });
    const c = l.ingest({ ...notif('X3b', 4000, '돈키호테', '2026-12-12T10:00'), kind: 'cancel' });
    expect(c.action).toBe('refunded');
    expect(c.transaction!.paymentStatus).toBe('refunded');
    expect(c.created!.transactionType).toBe('cancellation');
    expect(l.summary().actualSpent).toBe(0);
  });

  it('T-03b 취소 신호가 승인보다 먼저 와도 합쳐진다 (순서 뒤바뀜)', () => {
    const l = createTokyoLedger();
    expect(l.ingest({ ...notif('X3c', 2000, '카페', '2026-12-11T12:05'), kind: 'cancel' }).action).toBe('deferred');
    l.ingest(notif('X3c', 2000, '카페'));
    expect(l.list()[0].paymentStatus).toBe('voided');
    expect(l.summary().actualSpent).toBe(0);
  });

  it('T-04 부분 환불 (초과 환불은 잔액까지만)', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X4', 20_000, '돈키호테'));
    l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'X4', merchantName: '돈키호테', amount: 20_000, currency: 'JPY', exchangeRate: 9.0, occurredAt: JST('2026-12-12T00:00') });
    const full = Math.round(20_000 * 9 * 1.0125);
    l.ingest({ source: 'notification', kind: 'refund', externalTransactionId: 'X4', merchantName: '돈키호테', amount: 5000, currency: 'JPY', occurredAt: JST('2026-12-11T15:00') });
    const orig = l.list().find((t) => t.externalTransactionId === 'X4' && !t.refundOf)!;
    expect(orig.paymentStatus).toBe('partially_refunded');
    expect(l.summary().actualSpent).toBe(full - Math.round(full / 4));
    expect(l.summary().refunded).toBe(Math.round(full / 4));
    l.ingest({ source: 'notification', kind: 'refund', externalTransactionId: 'X4', merchantName: '돈키호테', amount: 99_999, currency: 'JPY', occurredAt: JST('2026-12-11T16:00') });
    expect(orig.paymentStatus).toBe('refunded');
    expect(orig.refundedOriginalAmount).toBe(20_000);
    expect(l.summary().actualSpent).toBe(0);
  });

  it('T-05 영수증과 카드 결제 중복 → 하나로 통합, 품목은 영수증 우선', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X5', 3000, '로손'));
    const r = l.ingest({ source: 'receipt', kind: 'purchase', merchantName: '로손 신주쿠점', merchantLocation: '신주쿠 3-1', amount: 3000, currency: 'JPY', occurredAt: JST('2026-12-11T12:30'), lineItems: ['오니기리', '녹차'] });
    expect(r.action).toBe('merged');
    expect(r.score).toBeGreaterThanOrEqual(0.85);
    expect(l.list()).toHaveLength(1);
    const t = l.list()[0];
    expect(t.lineItems).toEqual(['오니기리', '녹차']);
    expect(t.paymentSources).toEqual(['notification', 'receipt']);
    expect(l.summary().actualSpent).toBe(27_338);
  });

  it('T-05b 영수증 금액이 애매하면 중복 의심으로 확인 요청, 예산에는 한 건만', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X5b', 3000, '로손'));
    const r = l.ingest({ source: 'receipt', kind: 'purchase', merchantName: '로손', amount: 3080, currency: 'JPY', occurredAt: JST('2026-12-11T13:40') });
    expect(r.action).toBe('needs_review');
    expect(r.transaction!.suspectedDuplicateOf).toBeTruthy();
    expect(l.summary().actualSpent).toBe(27_338);
  });

  it('T-06 현금 환전 및 사용 (환전은 자산 이동, 사용 시 취득 환율)', () => {
    const l = createTokyoLedger();
    l.ingest({ source: 'manual', kind: 'exchange', merchantName: '환전', amount: 50_000, currency: 'JPY', baseAmountPaid: 450_000, feeBaseAmount: 3_000, occurredAt: JST('2026-12-11T09:00') });
    const s0 = l.summary();
    expect(s0.actualSpent).toBe(3_000); // 환전 수수료만 지출
    expect(s0.byCategory['수수료']).toBe(3_000);
    l.setBudget({});
    l.ingest({ source: 'manual', kind: 'cash_spend', merchantName: '라멘 (현금)', amount: 2000, currency: 'JPY', occurredAt: JST('2026-12-11T12:00') });
    expect(l.summary().actualSpent).toBe(3_000 + 18_000); // 2000 × 9.0 (취득 환율, 카드 수수료 없음)
    expect(l.wallets.list()[0].balance).toBe(48_000);
    expect(l.ingest({ source: 'manual', kind: 'cash_spend', merchantName: '과소비', amount: 999_999, currency: 'JPY', occurredAt: JST('2026-12-11T13:00') }).action).toBe('insufficient_balance');
  });

  it('T-07 교통카드 충전 및 사용', () => {
    const l = createTokyoLedger();
    l.ingest({ source: 'manual', kind: 'topup', merchantName: '교통카드 충전', amount: 5000, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-11T09:00') });
    expect(l.summary().actualSpent).toBe(0);
    l.ingest({ source: 'manual', kind: 'transit_spend', merchantName: '지하철', amount: 210, currency: 'JPY', occurredAt: JST('2026-12-11T09:10') });
    const transit = l.wallets.list().find((w) => w.kind === 'transit_card')!;
    expect(transit.balance).toBe(4790);
    expect(l.summary().actualSpent).toBe(Math.round(210 * 9 * 1.0125));
    expect(l.summary().byCategory['교통']).toBe(Math.round(210 * 9 * 1.0125));
  });

  it('T-08 해외 결제 환율 차이 (확정 금액이 항상 우선)', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X8', 10_000, '이자카야'));
    expect(l.summary().actualSpent).toBe(91_125);
    l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'X8', merchantName: '이자카야', amount: 10_000, currency: 'JPY', exchangeRate: 9.12, occurredAt: JST('2026-12-13T00:00') });
    const t = l.list()[0];
    expect(l.summary().actualSpent).toBe(92_340);
    expect(t.fxDifference).toBe(1_215);
    expect(t.transactionFee).toBe(92_340 - 91_200);
    // 명세서가 원화 확정 금액을 직접 주면 그 값을 쓴다
    l.ingest({ source: 'bank_api', kind: 'capture', externalTransactionId: 'X8', merchantName: '이자카야', amount: 10_000, currency: 'JPY', confirmedBaseAmount: 92_500, occurredAt: JST('2026-12-14T00:00') });
    expect(l.summary().actualSpent).toBe(92_340); // bank_api 권한 기본 꺼짐 → 무시
    l.grantConsent('bank_api');
    l.ingest({ source: 'bank_api', kind: 'capture', externalTransactionId: 'X8', merchantName: '이자카야', amount: 10_000, currency: 'JPY', confirmedBaseAmount: 92_500, occurredAt: JST('2026-12-14T00:00') });
    expect(l.summary().actualSpent).toBe(92_500);
  });

  it('T-09 여행과 무관한 결제 제외', () => {
    const l = createTokyoLedger();
    const r = l.ingest({ source: 'notification', kind: 'auth', externalTransactionId: 'X9', merchantName: '동영상 구독', amount: 9900, currency: 'KRW', recurring: true, maskedCard: '1234', occurredAt: JST('2026-12-11T03:00') });
    expect(r.action).toBe('needs_review');
    expect(r.transaction!.detectionConfidence).toBeLessThan(0.7);
    expect(l.summary().actualSpent).toBe(0);
    expect(l.summary().needsReviewCount).toBe(1);
    l.exclude(r.transaction!.transactionId);
    expect(r.transaction!.paymentStatus).toBe('excluded');
    expect(l.summary().actualSpent).toBe(0);
    // 다시 포함시키면 반영
    l.confirm(r.transaction!.transactionId);
    expect(l.summary().actualSpent).toBe(9900);
  });

  it('T-10 오프라인 결제 내역 등록 (기기에서 즉시 반영)', () => {
    const l = createTokyoLedger();
    for (let i = 0; i < 3; i++) l.addManual({ merchantName: `노점 ${i + 1}`, amount: 500, currency: 'JPY', paymentMethod: 'cash', occurredAt: JST(`2026-12-11T1${i}:00`) });
    // 수동 입력은 동일 내용이어도 각각 등록 (사용자가 직접 넣은 것)
    l.addManual({ merchantName: '노점 1', amount: 500, currency: 'JPY', paymentMethod: 'cash', occurredAt: JST('2026-12-11T10:00') });
    expect(l.list()).toHaveLength(4);
    expect(l.summary().actualSpent).toBe(4 * 4500);
    // 서버 대기열 전송은 apps/server/test/sync.test.ts에서 검증
  });

  it('T-11 사용자 수동 수정 및 복원', () => {
    const l = createTokyoLedger();
    l.ingest(notif('X11', 1000, '카페'));
    const t = l.list()[0];
    l.edit(t.transactionId, { baseAmount: 12_000, category: '기타' });
    // 자동 확정이 사용자 수정값을 덮지 않는다
    l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'X11', merchantName: '카페', amount: 1000, currency: 'JPY', exchangeRate: 9.0, occurredAt: JST('2026-12-12T00:00') });
    expect(l.summary().actualSpent).toBe(12_000);
    expect(t.merchantName).toBe('카페'); // 원본 보존
    expect(t.confirmedBaseAmount).toBe(9113);
    l.delete(t.transactionId);
    expect(l.summary().actualSpent).toBe(0);
    expect(l.list()).toHaveLength(0);
    expect(l.list({ includeDeleted: true })).toHaveLength(1);
    l.restore(t.transactionId);
    expect(l.summary().actualSpent).toBe(12_000);
    l.revert(t.transactionId);
    expect(l.summary().actualSpent).toBe(9113);
    expect(t.userModifiedFlag).toBe(false);
    // 특정 버전의 수정값으로 되돌리기
    const editedVersion = t.revisions.find((r) => r.message === '사용자 수정')!.version;
    l.revert(t.transactionId, { toVersion: editedVersion });
    expect(l.summary().actualSpent).toBe(12_000);
    expect(t.revisions.length).toBeGreaterThanOrEqual(6);
    // 낙관적 잠금
    expect(() => l.edit(t.transactionId, { category: '식비' }, { expectedVersion: 1 })).toThrow(/버전 충돌/);
  });

  it('T-12 예산 초과에 따른 일정 재설계 (결제·고정 일정 보존, 예약 변경은 승인 후)', () => {
    const l = createTokyoLedger({ seed: true });
    const engine = new BudgetForecastEngine();
    const forecasts: string[] = [];
    engine.attach(l, (f) => forecasts.push(f.state));
    l.ingest(notif('X12', 20_000, '면세점 쇼핑', '2026-12-11T14:00'));
    expect(forecasts.at(-1)).toBe('over'); // 결제 변경 시 자동 재계산

    const rp = new ItineraryReplanner(engine);
    const p = rp.propose(l);
    expect(p.mode).toBe('save');
    expect(p.covered).toBe(true);
    expect(p.changes.map((c) => c.itemId)).not.toContain('i3'); // 사용자 고정
    expect(p.changes.map((c) => c.itemId)).not.toContain('i8'); // 결제 완료
    const ids = p.changes.filter((c) => c.picked).map((c) => c.itemId);
    const needsBooking = p.changes.some((c) => c.picked && c.requiresBookingChange);
    if (needsBooking) expect(() => rp.apply(l, p, ids)).toThrow(ApprovalRequiredError);
    rp.apply(l, p, ids, { approvedBookingChanges: true });
    const after = engine.run(l);
    expect(after.variance).toBeGreaterThanOrEqual(0);
    expect(l.itinerary.find((i) => i.id === 'i3')!.title).toBe('시부야 스카이');
    expect(l.itinerary.find((i) => i.id === 'i8')!.title).toBe('팀랩 입장');
  });

  it('T-12b 예산 절약 시 업그레이드는 사용자가 켠 경우에만, 여유액 70% 이내', () => {
    const l = createTokyoLedger({ seed: true });
    l.setBudget({ total: 2_600_000 });
    const rp = new ItineraryReplanner();
    expect(rp.propose(l).mode).toBe('none');
    rp.upgradeOptIn = true;
    const p = rp.propose(l);
    expect(p.mode).toBe('upgrade');
    expect(p.achieved).toBeLessThanOrEqual(p.target);
    expect(p.target).toBe(Math.floor(0.7 * p.forecast.variance));
  });

  it('T-14 정산 금액 계산 (최소 송금, 합계 0, 환불 반영)', () => {
    const l = createTokyoLedger();
    const M = (merchantName: string, amount: number, payerId: string) => l.addManual({ merchantName, amount, currency: 'KRW', shared: true, payerId, occurredAt: JST('2026-12-11T19:00') });
    M('저녁', 90_000, 'me');
    M('택시', 30_000, 'minji');
    M('간식', 1, 'junho');
    M('입장권', 30_001, 'me');
    // 환불은 사용자가 판매처에서 직접 신청하고, 들어온 환불이 카드 알림으로 감지된다
    l.ingest({ source: 'notification', kind: 'auth', externalTransactionId: 'TK1', merchantName: '공동 입장권', amount: 3000, currency: 'JPY', shared: true, maskedCard: '1234', occurredAt: JST('2026-12-11T19:30') });
    l.ingest({ source: 'notification', kind: 'refund', externalTransactionId: 'TK1', merchantName: '공동 입장권', amount: 1000, currency: 'JPY', occurredAt: JST('2026-12-11T20:00') });
    const r = l.settlement();
    expect(Object.values(r.net).reduce((a, v) => a + v, 0)).toBe(0);
    expect(r.transfers.length).toBeLessThanOrEqual(2);
    expect(r.paid.me).toBe(90_000 + 30_001 + (27_338 - 9_113));
    // 개인 예산에는 본인 분담액만
    const mine = l.summary('me').actualSpent;
    expect(mine).toBe(r.share.me);
    expect(l.summary('me').actualSpent + l.summary('minji').actualSpent + l.summary('junho').actualSpent).toBe(150_002 + 27_338 - 9_113);
  });

  it('T-15 사용자 권한 철회 (수집 중단, 원문 삭제, 등록된 거래 유지)', () => {
    const l = createTokyoLedger();
    l.ingest({ ...notif('X15', 1000), rawRef: 'device://enc/1' });
    const purged = l.revokeConsent('notification');
    expect(purged).toBe(1);
    expect(l.ingest(notif('X16', 2000)).action).toBe('ignored_no_consent');
    expect(l.list()).toHaveLength(1);
    expect(l.storedSignals().every((s) => s.rawRef === null)).toBe(true);
    expect(l.list()[0].originalDataReference).toBeNull();
  });

  it('T-16 결제 정보 삭제', () => {
    const l = createTokyoLedger({ seed: true });
    const before = l.summary().scheduled;
    l.ingest({ source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-HTL2', merchantName: '호텔 잔금', amount: 360_000, currency: 'KRW', linkedBookingId: 'bk-hotel2', occurredAt: JST('2026-12-12T15:00') });
    expect(l.summary().scheduled).toBe(before - 360_000);
    l.wipePaymentData();
    const s = l.summary();
    expect(l.list({ includeDeleted: true })).toHaveLength(0);
    expect(l.storedSignals()).toHaveLength(0);
    expect(s.actualSpent).toBe(0);
    expect(s.scheduled).toBe(before);
    expect(l.wallets.list()).toHaveLength(0);
    expect(toCSV(l).trim().split('\n')).toHaveLength(1);
  });
});

describe('추가 검증', () => {
  it('같은 가맹점·금액 2회 실제 결제는 외부 거래 ID가 다르면 2건', () => {
    const l = createTokyoLedger();
    l.ingest(notif('C1', 500, '카페'));
    l.ingest(notif('C2', 500, '카페', '2026-12-11T12:01'));
    expect(l.list()).toHaveLength(2);
    expect(l.list().every((t) => t.paymentStatus === 'authorized')).toBe(true);
  });

  it('카드 끝 4자리가 다르면 즉시 다른 거래', () => {
    const l = createTokyoLedger();
    l.ingest({ ...notif('', 3000), externalTransactionId: undefined });
    l.ingest({ ...notif('', 3000, '로손 신주쿠점', '2026-12-11T12:01', '9999'), externalTransactionId: undefined });
    expect(l.list()).toHaveLength(2);
  });

  it('예약 결제 시 결제 예정 금액과 중복 없음', () => {
    const l = createTokyoLedger({ seed: true });
    const b = l.summary();
    l.ingest({ source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-HTL2', merchantName: '신주쿠 호텔 3~4박 잔금', amount: 360_000, currency: 'KRW', linkedBookingId: 'bk-hotel2', category: '숙박', occurredAt: JST('2026-12-12T15:00') });
    const a = l.summary();
    expect(a.scheduled).toBe(0);
    expect(a.freeToSpend).toBe(b.freeToSpend);
    expect(a.actualSpent).toBe(b.actualSpent + 360_000);
  });

  it('호텔 보증금은 보류 중으로만 표시하고 해제·매입에 따라 처리', () => {
    const l = createTokyoLedger();
    l.ingest({ source: 'notification', kind: 'deposit', externalTransactionId: 'D1', merchantName: '신주쿠 호텔 보증금', amount: 10_000, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-10T15:00') });
    let s = l.summary();
    expect(s.actualSpent).toBe(0);
    expect(s.onHold).toBe(91_125);
    l.ingest({ source: 'notification', kind: 'release', externalTransactionId: 'D1', merchantName: '신주쿠 호텔 보증금', amount: 10_000, currency: 'JPY', occurredAt: JST('2026-12-12T11:00') });
    s = l.summary();
    expect(s.onHold).toBe(0);
    expect(s.actualSpent).toBe(0);
    // 다른 보증금이 미니바 비용으로 일부 매입되면 그때 지출
    l.ingest({ source: 'notification', kind: 'preauth', externalTransactionId: 'D2', merchantName: '렌터카 임시 승인', amount: 30_000, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-12T09:00') });
    l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'D2', merchantName: '렌터카', amount: 12_000, currency: 'JPY', exchangeRate: 9.0, occurredAt: JST('2026-12-14T00:00') });
    s = l.summary();
    expect(s.onHold).toBe(0);
    expect(s.actualSpent).toBe(Math.round(12_000 * 9 * 1.0125));
  });

  it('명세서에만 있는 결제는 확정 거래로 새로 등록', () => {
    const l = createTokyoLedger();
    const r = l.ingest({ source: 'statement', kind: 'capture', externalTransactionId: 'S1', merchantName: '스타벅스 시부야', amount: 650, currency: 'JPY', exchangeRate: 9.05, maskedCard: '1234', occurredAt: JST('2026-12-11T08:00') });
    expect(r.action).toBe('created');
    expect(r.transaction!.paymentStatus).toBe('captured');
    expect(r.transaction!.confirmedBaseAmount).toBe(r.transaction!.estimatedBaseAmount);
  });

  it('시드 상태 예산 요약이 시뮬레이터와 같은 공식으로 계산된다', () => {
    const l = createTokyoLedger({ seed: true });
    const s = l.summary();
    expect(s.actualSpent).toBe(s.confirmedSpent + s.authorizedSpent - s.refunded);
    expect(s.remaining).toBe(s.total - s.actualSpent);
    expect(s.freeToSpend).toBe(s.remaining - s.scheduled - s.essentialUpcoming - s.reserve);
    expect(s.scheduled).toBe(360_000);
  });
});
