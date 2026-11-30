/**
 * 가상 결제 이벤트 시나리오: 도쿄 4박 5일 (2026-12-10 ~ 12-14), 기준 통화 KRW, 3인 동행.
 * 결제 시뮬레이터와 테스트가 같은 데이터를 쓴다. 실제 금융 데이터와 연결되지 않는다.
 */

import { TripLedger } from './ledger.js';
import { StaticFxRates } from './money.js';
import type { ItineraryItem, PaymentSignal, ScheduledPayment, Trip, TripBudget } from './types.js';

export const TOKYO_TRIP: Trip = {
  tripId: 'trip-tokyo',
  name: '도쿄 4박 5일',
  baseCurrency: 'KRW',
  startDate: '2026-12-10',
  days: 5,
  utcOffsetMinutes: 540,
  localCurrencies: ['JPY'],
  members: [
    { id: 'me', name: '나' },
    { id: 'minji', name: '민지' },
    { id: 'junho', name: '준호' },
  ],
  foreignFeeRates: { default: 0.0125 },
  stops: [
    { id: 's1', country: 'JP', city: '도쿄', startDay: 0, nights: 3, utcOffsetMinutes: 540 },
    { id: 's2', country: 'JP', city: '하코네', startDay: 3, nights: 1, utcOffsetMinutes: 540 },
  ],
};

export const TOKYO_BUDGET: TripBudget = {
  total: 2_000_000,
  reserve: 200_000,
  categories: { 식비: 400_000, 교통: 560_000, 숙박: 690_000, 관광: 100_000, 쇼핑: 30_000, 수수료: 10_000, 기타: 10_000 },
  daily: {},
  defaultDaily: 80_000,
  plannedDailyDiscretionary: 40_000,
};

export function tokyoItinerary(): ItineraryItem[] {
  return [
    { id: 'i1', time: '12:00', place: '츠키지 장외시장', transport: '지하철', day: 1, title: '츠키지 시장 점심', category: '식비', estimatedCost: 45_000, isPaid: false, isUserLocked: false, alternative: { title: '회전초밥 체인 점심', estimatedCost: 22_000 } },
    { id: 'i2', time: '16:30', place: '도쿄 타워', transport: '지하철', day: 1, title: '도쿄 타워 전망대', category: '관광', estimatedCost: 30_000, isPaid: false, isUserLocked: false, alternative: { title: '도쿄도청 무료 전망대', estimatedCost: 0 } },
    { id: 'i8', time: '10:00', place: '팀랩 플래닛 (도요스)', transport: '유리카모메', day: 2, title: '팀랩 입장', category: '관광', estimatedCost: 38_000, isPaid: false, isUserLocked: false },
    { id: 'i3', time: '17:30', place: '시부야 스크램블 스퀘어', transport: '지하철', day: 2, title: '시부야 스카이', category: '관광', estimatedCost: 25_000, isPaid: false, isUserLocked: true, alternative: { title: '무료 전망 데크', estimatedCost: 0 } },
    { id: 'i4', time: '19:30', place: '긴자', transport: '택시', day: 2, title: '가이세키 저녁', category: '식비', estimatedCost: 140_000, isPaid: false, isUserLocked: false, satisfactionLoss: 2, alternative: { title: '이자카야 저녁', estimatedCost: 50_000 }, upgrade: { title: '스시 오마카세 저녁', estimatedCost: 220_000 } },
    { id: 'i5', time: '08:30', place: '신주쿠역 → 하코네유모토', transport: '특급열차', day: 3, title: '하코네 왕복 특급열차', category: '교통', estimatedCost: 70_000, isPaid: false, isUserLocked: false, alternative: { title: '일반 열차 + 프리패스', estimatedCost: 52_000, requiresBookingChange: true }, upgrade: { title: '특급 그린석 업그레이드', estimatedCost: 98_000, requiresBookingChange: true } },
    { id: 'i6', time: '15:00', place: '하코네 료칸', transport: '도보', day: 3, title: '료칸 온천 입욕', category: '관광', estimatedCost: 30_000, isPaid: false, isUserLocked: false, alternative: { title: '마을 공중 온천', estimatedCost: 9_000 } },
    { id: 'i7', time: '10:00', place: '하코네 → 나리타 공항', transport: '리무진 버스', day: 4, title: '공항 리무진 버스', category: '교통', estimatedCost: 28_000, isPaid: false, isUserLocked: false, alternative: { title: '전철 환승으로 공항 이동', estimatedCost: 12_000 }, upgrade: { title: '공항 택시', estimatedCost: 95_000 } },
  ];
}

export function tokyoScheduled(): ScheduledPayment[] {
  return [{ id: 'sp1', title: '호텔 3~4박 잔금 (체크인 시 결제)', dueDate: '2026-12-12', amount: 360_000, paidAmount: 0, linkedBookingId: 'bk-hotel2', linkedItineraryId: null }];
}

export const JST = (local: string) => `${local}:00+09:00`;

/** 여행 2일차(12/11) 시작 상태의 예시 거래. */
export const TOKYO_SEED: PaymentSignal[] = [
  { source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-FLT', merchantName: '항공권 왕복 (인천-하네다)', amount: 420_000, currency: 'KRW', occurredAt: JST('2026-11-02T10:00'), linkedBookingId: 'bk-flight', category: '교통' },
  { source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-HTL1', merchantName: '신주쿠 호텔 1~2박', amount: 330_000, currency: 'KRW', occurredAt: JST('2026-11-03T09:00'), linkedBookingId: 'bk-hotel1', category: '숙박' },
  { source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-TLB', merchantName: '팀랩 입장권', amount: 38_000, currency: 'KRW', occurredAt: JST('2026-11-20T21:00'), linkedItineraryId: 'i8', category: '관광' },
  { source: 'manual', kind: 'exchange', merchantName: '공항 환전소', amount: 10_000, currency: 'JPY', baseAmountPaid: 90_000, occurredAt: JST('2026-12-10T10:00') },
  { source: 'manual', kind: 'topup', merchantName: '교통카드 충전 (현금)', amount: 2_000, currency: 'JPY', fundedBy: 'cash', occurredAt: JST('2026-12-10T10:20') },
  { source: 'manual', kind: 'cash_spend', merchantName: '카페 (현금)', amount: 1_100, currency: 'JPY', occurredAt: JST('2026-12-10T15:00') },
  { source: 'manual', kind: 'transit_spend', merchantName: '지하철 승차', amount: 420, currency: 'JPY', occurredAt: JST('2026-12-10T16:10') },
  { source: 'notification', kind: 'auth', externalTransactionId: 'A-1001', merchantName: '이치란 라멘 신주쿠', amount: 1_980, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-10T19:30') },
  { source: 'notification', kind: 'auth', externalTransactionId: 'A-1002', merchantName: '세븐일레븐 가부키초', amount: 860, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-10T21:10') },
];

export interface TokyoOptions {
  seed?: boolean;
  userId?: string;
  rate?: number;
  today?: number;
}

export function createTokyoLedger(opts: TokyoOptions = {}): TripLedger {
  const fx = new StaticFxRates({ 'JPY/KRW': opts.rate ?? 9.0 });
  const ledger = new TripLedger({
    trip: structuredClone(TOKYO_TRIP),
    budget: structuredClone(TOKYO_BUDGET),
    userId: opts.userId ?? 'me',
    fx,
    itinerary: tokyoItinerary(),
    scheduledPayments: tokyoScheduled(),
    now: () => JST('2026-12-11T12:00'),
  });
  ledger.todayOverride = opts.today ?? 1;
  if (opts.seed) for (const s of TOKYO_SEED) ledger.ingest(s);
  return ledger;
}
