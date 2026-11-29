/**
 * 새 여행 만들기: 여행지·날짜·동행자·예산을 받아 Trip과 TripBudget을 만든다.
 *
 * 여행지 목록은 한국에서 많이 가는 곳을 모은 것이다 (통화, 대표 도시의 UTC 오프셋).
 * 서머타임은 반영하지 않는다. 환율은 실제 환율 연동 전까지 쓰는 예시 값이다.
 */
import { StaticFxRates } from './money.js';
import type { CurrencyCode, Trip, TripBudget, TripMember } from './types.js';

export interface Destination {
  code: string;
  name: string;
  flag: string;
  city: string;
  currency: CurrencyCode;
  /** 대표 도시 표준시 UTC 오프셋 (분). */
  utcOffsetMinutes: number;
}

export const DESTINATIONS: Destination[] = [
  { code: 'JP', name: '일본', flag: '🇯🇵', city: '도쿄·오사카', currency: 'JPY', utcOffsetMinutes: 540 },
  { code: 'TW', name: '대만', flag: '🇹🇼', city: '타이베이', currency: 'TWD', utcOffsetMinutes: 480 },
  { code: 'VN', name: '베트남', flag: '🇻🇳', city: '다낭·하노이', currency: 'VND', utcOffsetMinutes: 420 },
  { code: 'TH', name: '태국', flag: '🇹🇭', city: '방콕', currency: 'THB', utcOffsetMinutes: 420 },
  { code: 'PH', name: '필리핀', flag: '🇵🇭', city: '세부·마닐라', currency: 'PHP', utcOffsetMinutes: 480 },
  { code: 'SG', name: '싱가포르', flag: '🇸🇬', city: '싱가포르', currency: 'SGD', utcOffsetMinutes: 480 },
  { code: 'MY', name: '말레이시아', flag: '🇲🇾', city: '쿠알라룸푸르', currency: 'MYR', utcOffsetMinutes: 480 },
  { code: 'ID', name: '인도네시아', flag: '🇮🇩', city: '발리', currency: 'IDR', utcOffsetMinutes: 480 },
  { code: 'HK', name: '홍콩', flag: '🇭🇰', city: '홍콩', currency: 'HKD', utcOffsetMinutes: 480 },
  { code: 'CN', name: '중국', flag: '🇨🇳', city: '상하이·베이징', currency: 'CNY', utcOffsetMinutes: 480 },
  { code: 'GU', name: '괌', flag: '🇬🇺', city: '괌', currency: 'USD', utcOffsetMinutes: 600 },
  { code: 'US-HI', name: '하와이', flag: '🇺🇸', city: '호놀룰루', currency: 'USD', utcOffsetMinutes: -600 },
  { code: 'US-W', name: '미국 서부', flag: '🇺🇸', city: 'LA·샌프란시스코', currency: 'USD', utcOffsetMinutes: -480 },
  { code: 'US-E', name: '미국 동부', flag: '🇺🇸', city: '뉴욕', currency: 'USD', utcOffsetMinutes: -300 },
  { code: 'CA', name: '캐나다', flag: '🇨🇦', city: '밴쿠버', currency: 'CAD', utcOffsetMinutes: -480 },
  { code: 'AU', name: '호주', flag: '🇦🇺', city: '시드니', currency: 'AUD', utcOffsetMinutes: 600 },
  { code: 'GB', name: '영국', flag: '🇬🇧', city: '런던', currency: 'GBP', utcOffsetMinutes: 0 },
  { code: 'FR', name: '프랑스', flag: '🇫🇷', city: '파리', currency: 'EUR', utcOffsetMinutes: 60 },
  { code: 'IT', name: '이탈리아', flag: '🇮🇹', city: '로마', currency: 'EUR', utcOffsetMinutes: 60 },
  { code: 'ES', name: '스페인', flag: '🇪🇸', city: '바르셀로나', currency: 'EUR', utcOffsetMinutes: 60 },
  { code: 'DE', name: '독일', flag: '🇩🇪', city: '베를린', currency: 'EUR', utcOffsetMinutes: 60 },
  { code: 'CZ', name: '체코', flag: '🇨🇿', city: '프라하', currency: 'CZK', utcOffsetMinutes: 60 },
  { code: 'CH', name: '스위스', flag: '🇨🇭', city: '취리히', currency: 'CHF', utcOffsetMinutes: 60 },
  { code: 'KR', name: '국내', flag: '🇰🇷', city: '제주·부산 등', currency: 'KRW', utcOffsetMinutes: 540 },
];

/**
 * 예시 환율: 1 통화 = ? 원. 실제 환율 연동 전까지 쓰는 값이라 실제와 다를 수 있다.
 * 명세서·금융 데이터의 확정 금액이 들어오면 그 값이 우선한다.
 */
export const SAMPLE_KRW_RATES: Record<CurrencyCode, number> = {
  KRW: 1,
  JPY: 9.0,
  USD: 1380,
  EUR: 1500,
  GBP: 1750,
  CNY: 190,
  HKD: 177,
  TWD: 43,
  THB: 39,
  VND: 0.055,
  SGD: 1030,
  PHP: 24,
  MYR: 300,
  IDR: 0.087,
  AUD: 900,
  CAD: 1000,
  CHF: 1570,
  CZK: 60,
  NZD: 830,
};

/** 예시 환율로 만든 환율표 (모든 통화 쌍, 원을 거쳐 계산). base는 예전 호출 호환용. */
export function sampleFxRates(_base: CurrencyCode = 'KRW'): StaticFxRates {
  const table: Record<string, number> = {};
  for (const [q, qk] of Object.entries(SAMPLE_KRW_RATES)) for (const [b, bk] of Object.entries(SAMPLE_KRW_RATES)) if (q !== b) table[`${q}/${b}`] = qk / bk;
  return new StaticFxRates(table);
}

/** 카테고리별 예산 기본 비율 (전체 예산에서 비상금을 뺀 금액 기준). */
export const DEFAULT_CATEGORY_SHARE: Record<string, number> = { 숙박: 0.3, 교통: 0.25, 식비: 0.25, 관광: 0.1, 쇼핑: 0.06, 수수료: 0.01, 기타: 0.03 };

export class TripSetupError extends Error {}

export function tripDayCount(startDate: string, endDate: string): number {
  const a = Date.parse(`${startDate}T00:00:00Z`);
  const b = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / 864e5) + 1;
}

/** 'YYYY-MM-DD' 형식이고 실제 있는 날짜인지. */
export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 전체 예산 → 카테고리별 예산 (100원 단위로 내림, 남는 돈은 기타에). */
export function splitBudget(spendable: number, share: Record<string, number> = DEFAULT_CATEGORY_SHARE): Record<string, number> {
  const out: Record<string, number> = {};
  let used = 0;
  for (const [c, r] of Object.entries(share)) {
    out[c] = Math.floor((spendable * r) / 100) * 100;
    used += out[c];
  }
  out['기타'] = (out['기타'] ?? 0) + Math.max(0, spendable - used);
  return out;
}

export interface NewTripInput {
  /** 비우면 '여행지 N박 M일'. */
  name?: string;
  /** DESTINATIONS의 code. 첫 번째가 시간대 기준. */
  destinations: string[];
  startDate: string;
  endDate: string;
  baseCurrency?: CurrencyCode;
  userId: string;
  myName?: string;
  /** 함께 가는 사람 이름 (나 제외). */
  companions?: string[];
  /** 전체 예산 (기준 통화 최소 단위). */
  totalBudget: number;
  /** 비상금. 기본: 전체의 10%. */
  reserve?: number;
  /** 카드 해외 결제 수수료율. 기본 1.25%. */
  foreignFeeRate?: number;
  /** 새 여행 id (기본: 무작위). */
  tripId?: string;
}

const MAX_DAYS = 90;

export function buildTrip(input: NewTripInput): { trip: Trip; budget: TripBudget } {
  const dests = input.destinations.map((c) => DESTINATIONS.find((d) => d.code === c)).filter((d): d is Destination => !!d);
  if (!dests.length) throw new TripSetupError('여행지를 하나 이상 골라 주세요');
  if (!isIsoDate(input.startDate) || !isIsoDate(input.endDate)) throw new TripSetupError('날짜를 2026-12-10처럼 입력해 주세요');
  const days = tripDayCount(input.startDate, input.endDate);
  if (days < 1) throw new TripSetupError('돌아오는 날이 출발일보다 빠를 수 없어요');
  if (days > MAX_DAYS) throw new TripSetupError(`여행 기간은 ${MAX_DAYS}일까지 만들 수 있어요`);
  if (!Number.isInteger(input.totalBudget) || input.totalBudget < 0) throw new TripSetupError('예산은 0 이상의 숫자로 넣어 주세요');
  const base = input.baseCurrency ?? 'KRW';
  const reserve = Math.min(input.totalBudget, input.reserve ?? Math.floor((input.totalBudget * 0.1) / 1000) * 1000);
  const spendable = input.totalBudget - reserve;

  const names = (input.companions ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 19);
  const members: TripMember[] = [{ id: input.userId, name: input.myName?.trim() || '나' }];
  names.forEach((n, i) => members.push({ id: `${input.userId}-m${i + 1}`, name: n.slice(0, 20) }));

  const nights = days - 1;
  const place = dests.map((d) => d.name).join('·');
  const name = input.name?.trim().slice(0, 40) || `${place} ${nights ? `${nights}박 ` : ''}${days}일`;
  const localCurrencies = [...new Set(dests.map((d) => d.currency).filter((c) => c !== base))];

  const trip: Trip = {
    tripId: input.tripId ?? `trip-${Math.random().toString(36).slice(2, 10)}`,
    name,
    baseCurrency: base,
    startDate: input.startDate,
    days,
    utcOffsetMinutes: dests[0].utcOffsetMinutes,
    localCurrencies,
    members,
    foreignFeeRates: { default: localCurrencies.length ? (input.foreignFeeRate ?? 0.0125) : 0 },
  };
  const defaultDaily = Math.floor((spendable * (DEFAULT_CATEGORY_SHARE['식비'] + DEFAULT_CATEGORY_SHARE['쇼핑'] + DEFAULT_CATEGORY_SHARE['기타'])) / days / 1000) * 1000;
  const budget: TripBudget = {
    total: input.totalBudget,
    reserve,
    categories: splitBudget(spendable),
    daily: {},
    defaultDaily,
    plannedDailyDiscretionary: Math.floor(defaultDaily / 2 / 1000) * 1000,
  };
  return { trip, budget };
}

/** 여행 전·중·후 (현지 날짜 기준). */
export function tripPhase(trip: Pick<Trip, 'startDate' | 'days' | 'utcOffsetMinutes'>, nowIso: string): { phase: 'before' | 'during' | 'after'; daysUntil: number; day: number } {
  const local = new Date(Date.parse(nowIso) + trip.utcOffsetMinutes * 60000).toISOString().slice(0, 10);
  const idx = tripDayCount(trip.startDate, local) - 1;
  if (idx < 0) return { phase: 'before', daysUntil: -idx, day: 0 };
  if (idx >= trip.days) return { phase: 'after', daysUntil: 0, day: trip.days - 1 };
  return { phase: 'during', daysUntil: 0, day: idx };
}
