/**
 * 가상 결제 이벤트 시뮬레이션 (터미널). `npm run simulate`
 * 도쿄 2일차 상태에서 자동 등록 → 중복 → 영수증 병합 → 확정(환율) → 환불 → 예산 초과 → 일정 재설계 순서로 재생한다.
 */
import { BudgetForecastEngine, ItineraryReplanner, JST, createTokyoLedger, type PaymentSignal } from '../index.js';

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const l = createTokyoLedger({ seed: true });
const engine = new BudgetForecastEngine();

const step = (label: string, sig: PaymentSignal) => {
  const r = l.ingest(sig);
  const f = engine.run(l);
  console.log(`• ${label.padEnd(28)} → ${r.action.padEnd(24)} 실제 지출 ${won(f.summary.actualSpent).padStart(12)} · 자유 사용 가능 ${won(f.summary.freeToSpend).padStart(12)} · 예측 ${f.state}`);
};

const n = (ext: string, amount: number, merchantName: string, at: string): PaymentSignal => ({ source: 'notification', kind: 'auth', externalTransactionId: ext, merchantName, amount, currency: 'JPY', maskedCard: '1234', occurredAt: JST(at) });

console.log(`\n${l.trip.name} · 예산 ${won(l.budget.total)} · 비상금 ${won(l.budget.reserve)}\n`);
step('카드 승인 · 로손 ¥3,000', n('A-2001', 3000, '로손 신주쿠점', '2026-12-11T09:10'));
step('같은 알림 재수신', n('A-2001', 3000, '로손 신주쿠점', '2026-12-11T09:10'));
step('영수증 촬영 (같은 결제)', { source: 'receipt', kind: 'purchase', merchantName: '로손 신주쿠점', amount: 3000, currency: 'JPY', occurredAt: JST('2026-12-11T09:40'), lineItems: ['오니기리', '녹차'] });
step('카드 승인 · 이자카야 ¥10,000', n('A-2002', 10_000, '이자카야 토리키', '2026-12-11T20:00'));
step('청구 확정 (환율 9.12)', { source: 'statement', kind: 'capture', externalTransactionId: 'A-2002', merchantName: '이자카야 토리키', amount: 10_000, currency: 'JPY', exchangeRate: 9.12, occurredAt: JST('2026-12-13T00:00') });
step('부분 환불 ¥5,000', { source: 'notification', kind: 'refund', externalTransactionId: 'A-2002', merchantName: '이자카야 토리키', amount: 5000, currency: 'JPY', occurredAt: JST('2026-12-11T21:00') });
step('환전 ¥50,000', { source: 'manual', kind: 'exchange', merchantName: '시내 환전소', amount: 50_000, currency: 'JPY', baseAmountPaid: 450_000, occurredAt: JST('2026-12-11T11:00') });
step('여행 무관 구독 결제', { source: 'notification', kind: 'auth', externalTransactionId: 'A-2003', merchantName: '동영상 구독 (정기)', amount: 9900, currency: 'KRW', recurring: true, maskedCard: '1234', occurredAt: JST('2026-12-11T03:00') });
step('면세점 쇼핑 ¥20,000', n('A-2004', 20_000, '면세점 쇼핑 긴자', '2026-12-11T15:00'));

const rp = new ItineraryReplanner(engine);
const p = rp.propose(l);
console.log(`\n일정 재설계 제안 (${p.mode}) · 부족액 ${won(p.target)} · 절감 ${won(p.achieved)}`);
for (const c of p.changes) console.log(`  ${c.picked ? '✓' : ' '} ${c.day + 1}일차 ${c.from} → ${c.to} (${won(c.delta)})${c.requiresBookingChange ? ' · 예약 변경 승인 필요' : ''}`);
console.log(`  유지: ${p.kept.join(', ')}`);
rp.apply(l, p, p.changes.filter((c) => c.picked).map((c) => c.itemId), { approvedBookingChanges: true });
const after = engine.run(l);
console.log(`\n적용 후 예측 ${after.state} · 여유 ${won(after.variance)}\n`);
