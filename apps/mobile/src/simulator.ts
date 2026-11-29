/**
 * 가상 결제 이벤트 (실제 금융 데이터 연동 전 검증용). 결제 시뮬레이터 프로토타입과 같은 시나리오.
 */
import type { PaymentSignal, TripLedger } from '@travel-one/core';

let ext = 3000;
let minute = 0;

function at(l: TripLedger): string {
  minute += 17;
  const day = l.dayIso(Math.min(l.today, l.trip.days - 1));
  const h = 9 + Math.floor(minute / 60);
  const m = minute % 60;
  return `${day}T${String(Math.min(h, 23)).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+09:00`;
}

export interface SimEvent {
  id: string;
  group: string;
  label: string;
  make: (l: TripLedger, last: { notif?: PaymentSignal }) => PaymentSignal | PaymentSignal[] | null;
}

const card = (merchantName: string, amount: number, l: TripLedger): PaymentSignal => ({
  source: 'notification',
  kind: 'auth',
  externalTransactionId: `A-${++ext}`,
  merchantName,
  amount,
  currency: 'JPY',
  maskedCard: '1234',
  occurredAt: at(l),
});

const lastCard = (l: TripLedger) =>
  [...l.list()].reverse().find((t) => t.paymentMethod === 'card' && !t.refundOf && t.transactionType === 'purchase' && t.originalCurrency === 'JPY');

export const SIM_EVENTS: SimEvent[] = [
  { id: 'auth', group: '카드 결제', label: '카드 승인 알림 · 로손 ¥3,000', make: (l, last) => (last.notif = card('로손 신주쿠점', 3000, l)) },
  { id: 'dupe', group: '카드 결제', label: '같은 알림 다시 받기', make: (l, last) => last.notif ?? (last.notif = card('로손 신주쿠점', 3000, l)) },
  {
    id: 'receipt',
    group: '카드 결제',
    label: '영수증 촬영 · 마지막 카드 결제와 같은 결제',
    make: (l) => {
      const t = lastCard(l);
      if (!t) return null;
      return { source: 'receipt', kind: 'purchase', merchantName: `${t.merchantName}`, amount: t.originalAmount, currency: 'JPY', occurredAt: new Date(Date.parse(t.transactionDate) + 20 * 60000).toISOString(), lineItems: ['오니기리 2', '녹차'] };
    },
  },
  { id: 'auth10', group: '카드 결제', label: '카드 승인 알림 · 이자카야 ¥10,000', make: (l, last) => (last.notif = card('이자카야 토리키', 10_000, l)) },
  {
    id: 'capture',
    group: '카드 결제',
    label: '청구 확정 · 마지막 승인 (환율 9.12)',
    make: (l) => {
      const t = [...l.list({ status: 'authorized' })].reverse().find((x) => x.transactionType === 'purchase');
      return t ? { source: 'statement', kind: 'capture', externalTransactionId: t.externalTransactionId ?? undefined, merchantName: t.merchantName, amount: t.originalAmount, currency: t.originalCurrency, exchangeRate: 9.12, occurredAt: at(l) } : null;
    },
  },
  {
    id: 'cancel',
    group: '카드 결제',
    label: '결제 취소 · 마지막 카드 결제 전체 취소',
    make: (l) => {
      const t = lastCard(l);
      return t ? { source: 'notification', kind: 'cancel', externalTransactionId: t.externalTransactionId ?? undefined, merchantName: t.merchantName, amount: t.originalAmount, currency: t.originalCurrency, maskedCard: '1234', occurredAt: at(l) } : null;
    },
  },
  {
    id: 'refund',
    group: '카드 결제',
    label: '카드사 환불 알림 ¥5,000 · 마지막 결제',
    make: (l) => {
      const t = lastCard(l);
      return t ? { source: 'notification', kind: 'refund', externalTransactionId: t.externalTransactionId ?? undefined, merchantName: t.merchantName, amount: 5000, currency: t.originalCurrency, occurredAt: at(l) } : null;
    },
  },
  { id: 'big', group: '카드 결제', label: '카드 승인 알림 · 면세점 쇼핑 ¥20,000', make: (l, last) => (last.notif = card('면세점 쇼핑 긴자', 20_000, l)) },
  { id: 'twice', group: '카드 결제', label: '같은 카페에서 ¥500 두 번 결제', make: (l) => [card('블루보틀 카페', 500, l), card('블루보틀 카페', 500, l)] },
  { id: 'exch', group: '현금 · 교통카드', label: '환전 450,000원 → ¥50,000', make: (l) => ({ source: 'manual', kind: 'exchange', merchantName: '시내 환전소', amount: 50_000, currency: 'JPY', baseAmountPaid: 450_000, occurredAt: at(l) }) },
  { id: 'cash', group: '현금 · 교통카드', label: '현금 사용 · 라멘 ¥2,000', make: (l) => ({ source: 'manual', kind: 'cash_spend', merchantName: '라멘 (현금)', amount: 2000, currency: 'JPY', occurredAt: at(l) }) },
  { id: 'topup', group: '현금 · 교통카드', label: '교통카드 충전 ¥5,000 (카드)', make: (l) => ({ source: 'manual', kind: 'topup', merchantName: '교통카드 충전', amount: 5000, currency: 'JPY', maskedCard: '1234', occurredAt: at(l) }) },
  { id: 'ride', group: '현금 · 교통카드', label: '교통카드 승차 ¥210', make: (l) => ({ source: 'manual', kind: 'transit_spend', merchantName: '지하철 승차', amount: 210, currency: 'JPY', occurredAt: at(l) }) },
  {
    id: 'unrel',
    group: '기타 출처',
    label: '여행과 무관한 결제 · 국내 구독 9,900원',
    make: (l) => ({ source: 'notification', kind: 'auth', externalTransactionId: `A-${++ext}`, merchantName: '동영상 구독 (정기)', amount: 9900, currency: 'KRW', recurring: true, maskedCard: '1234', occurredAt: at(l) }),
  },
  {
    id: 'hotel',
    group: '기타 출처',
    label: '앱 내 결제 · 호텔 3~4박 잔금 360,000원',
    make: (l) => ({ source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-HTL2', merchantName: '신주쿠 호텔 3~4박 잔금', amount: 360_000, currency: 'KRW', linkedBookingId: 'bk-hotel2', category: '숙박', occurredAt: at(l) }),
  },
  {
    id: 'deposit',
    group: '기타 출처',
    label: '호텔 보증금 임시 승인 ¥10,000',
    make: (l) => ({ source: 'notification', kind: 'deposit', externalTransactionId: `D-${++ext}`, merchantName: '신주쿠 호텔 보증금', amount: 10_000, currency: 'JPY', maskedCard: '1234', occurredAt: at(l) }),
  },
  {
    id: 'shared',
    group: '기타 출처',
    label: '공동 경비 · 민지가 저녁 ¥18,000 결제',
    make: (l) => ({ source: 'manual', kind: 'purchase', merchantName: '야키니쿠 저녁 (공동)', amount: 18_000, currency: 'JPY', shared: true, payerId: 'minji', paymentMethod: 'card', occurredAt: at(l) }),
  },
];
