/**
 * 새 여행 만들기: 여행지·날짜·동행자·예산을 받아 Trip과 TripBudget을 만든다.
 *
 * 여행지 목록은 한국에서 많이 가는 곳을 모은 것이다 (통화, 대표 도시의 UTC 오프셋).
 * 서머타임은 반영하지 않는다. 환율은 실제 환율 연동 전까지 쓰는 예시 값이다.
 */
import { StaticFxRates } from './money.js';
import type { CurrencyCode, ItineraryItem, Trip, TripBudget, TripMember, TripStop } from './types.js';

export interface Destination {
  code: string;
  name: string;
  flag: string;
  city: string;
  currency: CurrencyCode;
  /** 대표 도시 표준시 UTC 오프셋 (분). */
  utcOffsetMinutes: number;
  /** 고를 수 있는 도시. 시간대가 대표 도시와 다르면 utcOffsetMinutes를 따로 적는다. */
  cities: DestinationCity[];
}

export interface DestinationCity {
  name: string;
  utcOffsetMinutes?: number;
}

const C = (...names: string[]): DestinationCity[] => names.map((name) => ({ name }));

export const DESTINATIONS: Destination[] = [
  { code: 'JP', name: '일본', flag: '🇯🇵', city: '도쿄·오사카', currency: 'JPY', utcOffsetMinutes: 540, cities: C('도쿄', '오사카', '교토', '후쿠오카', '삿포로', '오키나와', '나고야', '고베', '나라', '하코네') },
  { code: 'TW', name: '대만', flag: '🇹🇼', city: '타이베이', currency: 'TWD', utcOffsetMinutes: 480, cities: C('타이베이', '타이중', '가오슝', '타이난', '지우펀') },
  { code: 'VN', name: '베트남', flag: '🇻🇳', city: '다낭·하노이', currency: 'VND', utcOffsetMinutes: 420, cities: C('다낭', '하노이', '호치민', '나트랑', '푸꾸옥', '호이안', '달랏') },
  { code: 'TH', name: '태국', flag: '🇹🇭', city: '방콕', currency: 'THB', utcOffsetMinutes: 420, cities: C('방콕', '푸껫', '치앙마이', '파타야', '끄라비', '코사무이') },
  { code: 'PH', name: '필리핀', flag: '🇵🇭', city: '세부·마닐라', currency: 'PHP', utcOffsetMinutes: 480, cities: C('세부', '마닐라', '보라카이', '보홀', '팔라완') },
  { code: 'SG', name: '싱가포르', flag: '🇸🇬', city: '싱가포르', currency: 'SGD', utcOffsetMinutes: 480, cities: C('싱가포르') },
  { code: 'MY', name: '말레이시아', flag: '🇲🇾', city: '쿠알라룸푸르', currency: 'MYR', utcOffsetMinutes: 480, cities: C('쿠알라룸푸르', '코타키나발루', '페낭', '랑카위', '말라카') },
  { code: 'ID', name: '인도네시아', flag: '🇮🇩', city: '발리', currency: 'IDR', utcOffsetMinutes: 480, cities: [{ name: '발리' }, { name: '자카르타', utcOffsetMinutes: 420 }, { name: '롬복' }, { name: '족자카르타', utcOffsetMinutes: 420 }] },
  { code: 'HK', name: '홍콩', flag: '🇭🇰', city: '홍콩', currency: 'HKD', utcOffsetMinutes: 480, cities: C('홍콩', '마카오') },
  { code: 'CN', name: '중국', flag: '🇨🇳', city: '상하이·베이징', currency: 'CNY', utcOffsetMinutes: 480, cities: C('상하이', '베이징', '칭다오', '청두', '시안', '광저우', '장가계') },
  { code: 'GU', name: '괌', flag: '🇬🇺', city: '괌', currency: 'USD', utcOffsetMinutes: 600, cities: C('괌') },
  { code: 'US-HI', name: '하와이', flag: '🇺🇸', city: '호놀룰루', currency: 'USD', utcOffsetMinutes: -600, cities: C('호놀룰루', '마우이', '빅아일랜드') },
  { code: 'US-W', name: '미국 서부', flag: '🇺🇸', city: 'LA·샌프란시스코', currency: 'USD', utcOffsetMinutes: -480, cities: [{ name: 'LA' }, { name: '샌프란시스코' }, { name: '라스베이거스' }, { name: '시애틀' }, { name: '샌디에이고' }, { name: '그랜드캐니언', utcOffsetMinutes: -420 }] },
  { code: 'US-E', name: '미국 동부', flag: '🇺🇸', city: '뉴욕', currency: 'USD', utcOffsetMinutes: -300, cities: C('뉴욕', '워싱턴 D.C.', '보스턴', '마이애미', '올랜도', '나이아가라') },
  { code: 'CA', name: '캐나다', flag: '🇨🇦', city: '밴쿠버', currency: 'CAD', utcOffsetMinutes: -480, cities: [{ name: '밴쿠버' }, { name: '빅토리아' }, { name: '휘슬러' }, { name: '토론토', utcOffsetMinutes: -300 }, { name: '몬트리올', utcOffsetMinutes: -300 }, { name: '퀘벡', utcOffsetMinutes: -300 }, { name: '밴프', utcOffsetMinutes: -420 }] },
  { code: 'AU', name: '호주', flag: '🇦🇺', city: '시드니', currency: 'AUD', utcOffsetMinutes: 600, cities: [{ name: '시드니' }, { name: '멜버른' }, { name: '브리즈번' }, { name: '골드코스트' }, { name: '케언스' }, { name: '퍼스', utcOffsetMinutes: 480 }] },
  { code: 'GB', name: '영국', flag: '🇬🇧', city: '런던', currency: 'GBP', utcOffsetMinutes: 0, cities: C('런던', '에든버러', '맨체스터', '옥스퍼드', '리버풀') },
  { code: 'FR', name: '프랑스', flag: '🇫🇷', city: '파리', currency: 'EUR', utcOffsetMinutes: 60, cities: C('파리', '니스', '리옹', '마르세유', '몽생미셸', '스트라스부르') },
  { code: 'IT', name: '이탈리아', flag: '🇮🇹', city: '로마', currency: 'EUR', utcOffsetMinutes: 60, cities: C('로마', '피렌체', '베네치아', '밀라노', '나폴리', '아말피') },
  { code: 'ES', name: '스페인', flag: '🇪🇸', city: '바르셀로나', currency: 'EUR', utcOffsetMinutes: 60, cities: C('바르셀로나', '마드리드', '세비야', '그라나다', '발렌시아') },
  { code: 'DE', name: '독일', flag: '🇩🇪', city: '베를린', currency: 'EUR', utcOffsetMinutes: 60, cities: C('베를린', '뮌헨', '프랑크푸르트', '하이델베르크', '퓌센') },
  { code: 'CZ', name: '체코', flag: '🇨🇿', city: '프라하', currency: 'CZK', utcOffsetMinutes: 60, cities: C('프라하', '체스키크룸로프', '브르노') },
  { code: 'CH', name: '스위스', flag: '🇨🇭', city: '취리히', currency: 'CHF', utcOffsetMinutes: 60, cities: C('취리히', '인터라켄', '루체른', '제네바', '체르마트', '베른') },
  { code: 'KR', name: '국내', flag: '🇰🇷', city: '제주·부산 등', currency: 'KRW', utcOffsetMinutes: 540, cities: C('제주', '부산', '강릉', '경주', '여수', '전주', '속초', '서울', '인천', '수원·용인', '가평·양평', '파주', '춘천', '정선·평창', '대전', '공주·부여', '단양·제천', '태안·보령', '군산', '대구', '통영·거제', '울산', '포항·영덕', '안동·영주', '동해·삼척', '청주', '광주·담양', '목포·신안', '순천·광양·보성', '해남·완도·진도', '남해·하동·사천', '진주·산청', '창원·진해', '남원·지리산', '정읍·부안·고창', '울릉도') },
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

/** 실시간 환율 (1 단위 = ? 원). 앱이 받아 오면 채우고, 없는 통화는 예시 값을 쓴다. */
const liveKrw: Partial<Record<CurrencyCode, number>> = {};
let liveAsOf: string | null = null;

/** 실시간 환율을 넣는다. rates는 '1 단위 = ? 원'. 0 이하·숫자가 아닌 값은 버린다. */
export function setLiveKrwRates(rates: Partial<Record<CurrencyCode, number>>, asOf: string): void {
  for (const [c, v] of Object.entries(rates)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) liveKrw[c as CurrencyCode] = v;
  liveAsOf = asOf;
}

/** 지금 쓰는 환율이 실시간인지 (화면 안내용). */
export function fxRateInfo(currency?: CurrencyCode): { source: 'live' | 'sample'; asOf: string | null } {
  const live = currency ? liveKrw[currency] != null || currency === 'KRW' : Object.keys(liveKrw).length > 0;
  return live && liveAsOf ? { source: 'live', asOf: liveAsOf } : { source: 'sample', asOf: null };
}

/** 테스트용: 실시간 환율 지우기. */
export function clearLiveKrwRates(): void {
  for (const k of Object.keys(liveKrw)) delete liveKrw[k as CurrencyCode];
  liveAsOf = null;
}

/**
 * Frankfurter(유럽중앙은행 기준 환율, 키 없음) 응답을 '1 단위 = ? 원'으로 바꾼다.
 * 요청: https://api.frankfurter.dev/v1/latest?base=KRW → { base: 'KRW', date, rates: { JPY: 0.107, ... } }
 */
export function parseFrankfurterKrw(json: unknown): { rates: Partial<Record<CurrencyCode, number>>; asOf: string } | null {
  const j = json as { base?: string; date?: string; rates?: Record<string, number> } | null;
  if (!j || j.base !== 'KRW' || !j.rates || typeof j.date !== 'string') return null;
  const rates: Partial<Record<CurrencyCode, number>> = { KRW: 1 };
  for (const [c, perKrw] of Object.entries(j.rates)) if (typeof perKrw === 'number' && perKrw > 0) rates[c as CurrencyCode] = 1 / perKrw;
  return Object.keys(rates).length > 1 ? { rates, asOf: j.date } : null;
}

/** 원을 거쳐 계산하는 환율표: 실시간 값이 있으면 그것, 없으면 예시 값. set()으로 넣은 쌍이 가장 우선. */
class KrwCrossRates extends StaticFxRates {
  private own: Record<string, number> = {};
  constructor() {
    super({});
  }
  override set(quote: CurrencyCode, base: CurrencyCode, rate: number): void {
    this.own[`${quote}/${base}`] = rate;
  }
  override rate(quote: CurrencyCode, base: CurrencyCode): number {
    if (quote === base) return 1;
    const own = this.own[`${quote}/${base}`];
    if (own != null) return own;
    const k = (c: CurrencyCode) => liveKrw[c] ?? SAMPLE_KRW_RATES[c];
    const q = k(quote);
    const b = k(base);
    if (q == null || b == null) throw new Error(`환율 없음: ${quote}/${base}`);
    return q / b;
  }
}

/** 환율표 (모든 통화 쌍, 원을 거쳐 계산). 실시간 환율을 받으면 그 값으로 바뀐다. base는 예전 호출 호환용. */
export function sampleFxRates(_base: CurrencyCode = 'KRW'): StaticFxRates {
  return new KrwCrossRates();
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
  /** DESTINATIONS의 code. 첫 번째가 시간대 기준. stops를 주면 stops에서 만든다. */
  destinations?: string[];
  /**
   * 들르는 도시 순서. 마지막 도시의 nights는 비워 두면 남은 밤 전부.
   * 마지막이 아닌 도시는 1박 이상이어야 한다.
   */
  stops?: StopInput[];
  startDate: string;
  endDate: string;
  baseCurrency?: CurrencyCode;
  userId: string;
  myName?: string;
  /** 함께 가는 사람 이름 (나 제외). */
  companions?: string[];
  /** 예산 (기준 통화 최소 단위). budgetMode가 group이면 일행 전체 금액. */
  totalBudget: number;
  /** personal(기본) = 내 몫만, group = 일행 전체 예산 → 인원수로 나눠 내 몫을 정한다. */
  budgetMode?: 'personal' | 'group';
  /** 비상금. 기본: 전체의 10%. */
  reserve?: number;
  /** 카드 해외 결제 수수료율. 기본 1.25%. */
  foreignFeeRate?: number;
  /** 새 여행 id (기본: 무작위). */
  tripId?: string;
}

export interface StopInput {
  country: string;
  city: string;
  nights?: number;
}

const MAX_DAYS = 90;
const MAX_STOPS = 10;

export function findDestination(code: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.code === code);
}

/** 도시의 UTC 오프셋. 목록에 없는 도시(직접 입력)는 그 나라 대표 시간대. */
export function cityOffset(country: string, city: string): number {
  const d = findDestination(country);
  if (!d) return 0;
  return d.cities.find((c) => c.name === city)?.utcOffsetMinutes ?? d.utcOffsetMinutes;
}

/**
 * 도시 순서와 박 수로 도착 일차를 정한다. 마지막 도시는 남은 밤 전부.
 * 기간이 줄어 자리가 없는 도시는 뒤에서부터 빠진다 (여행 기간을 바꿀 때 쓴다).
 */
export function layoutStops<T extends { nights: number }>(stops: T[], days: number): Array<T & { startDay: number }> {
  const total = Math.max(0, days - 1);
  const out: Array<T & { startDay: number }> = [];
  let day = 0;
  for (let i = 0; i < stops.length; i++) {
    const n = Math.max(1, Math.floor(stops[i].nights || 0));
    const last = i === stops.length - 1 || day + n >= total;
    out.push({ ...stops[i], startDay: day, nights: last ? total - day : n });
    if (last) break;
    day += n;
  }
  return out;
}

/** 그 일차에 머무는 도시 (이동하는 날은 새로 도착하는 도시). */
export function stopForDay(trip: Pick<Trip, 'stops'>, day: number): TripStop | undefined {
  const stops = trip.stops ?? [];
  let found: TripStop | undefined;
  for (const s of stops) if (s.startDay <= day) found = s;
  return found;
}

/** 도시 이동이 있는 날이면 [떠나는 도시, 도착하는 도시]. */
export function transferOnDay(trip: Pick<Trip, 'stops'>, day: number): [TripStop, TripStop] | undefined {
  const stops = trip.stops ?? [];
  const i = stops.findIndex((s, k) => k > 0 && s.startDay === day);
  return i > 0 ? [stops[i - 1], stops[i]] : undefined;
}

/**
 * 도시별 기본 일정 뼈대: 첫 도시 도착·체크인, 도시를 옮기는 날 이동·체크인, 마지막 날 귀국.
 * 비용은 0원으로 두고 사용자가 채운다 (예상 지출을 부풀리지 않도록).
 */
export function skeletonItinerary(trip: Pick<Trip, 'stops' | 'days'>): ItineraryItem[] {
  const stops = trip.stops ?? [];
  if (!stops.length) return [];
  const items: ItineraryItem[] = [];
  const add = (day: number, title: string, category: string, place: string, transport?: string) =>
    items.push({ id: `it${items.length + 1}`, day, title, category, estimatedCost: 0, isPaid: false, isUserLocked: false, place, ...(transport ? { transport } : {}) });
  stops.forEach((s, i) => {
    if (i === 0) add(s.startDay, `${s.city} 도착`, '교통', s.city, '항공');
    else add(s.startDay, `${stops[i - 1].city} → ${s.city} 이동`, '교통', s.city);
    if (s.nights > 0) add(s.startDay, `${s.city} 숙소 체크인 (${s.nights}박)`, '숙박', s.city);
  });
  const last = stops[stops.length - 1];
  add(trip.days - 1, `${last.city} 출발 · 귀국`, '교통', last.city, '항공');
  return items;
}

/** 입력한 도시 순서를 검사하고 도착 일차·시간대를 붙인다. 문제가 있으면 TripSetupError. */
export function planStops(input: StopInput[], days: number): TripStop[] {
  const raw = input.map((s) => ({ country: s.country, city: s.city.trim().slice(0, 30), nights: s.nights }));
  if (!raw.length) return [];
  if (raw.length > MAX_STOPS) throw new TripSetupError(`도시는 ${MAX_STOPS}곳까지 넣을 수 있어요`);
  const total = days - 1;
  for (const s of raw) {
    if (!findDestination(s.country)) throw new TripSetupError('나라를 목록에서 골라 주세요');
    if (!s.city) throw new TripSetupError('도시를 골라 주세요');
  }
  if (raw.length > 1 && total < 1) throw new TripSetupError('당일 여행은 도시 하나만 넣을 수 있어요');
  const head = raw.slice(0, -1);
  for (const s of head) if (s.nights == null || !Number.isInteger(s.nights) || s.nights < 1) throw new TripSetupError(`${s.city}에서 며칠 밤을 묵는지 1박 이상으로 넣어 주세요`);
  const used = head.reduce((a, s) => a + (s.nights as number), 0);
  if (used >= total && raw.length > 1) throw new TripSetupError(`도시별 박 수 합이 여행 기간(${total}박)보다 많아요. 마지막 도시에 묵을 밤이 남아야 해요`);
  const lastNights = raw[raw.length - 1].nights;
  if (lastNights != null && lastNights !== total - used) throw new TripSetupError(`도시별 박 수 합(${used + lastNights}박)이 여행 기간(${total}박)과 달라요`);
  return layoutStops(raw.map((s) => ({ ...s, nights: s.nights ?? 0 })), days).map((s, i) => ({
    id: `s${i + 1}`,
    country: s.country,
    city: s.city,
    startDay: s.startDay,
    nights: s.nights,
    utcOffsetMinutes: cityOffset(s.country, s.city),
  }));
}

/** 입력한 예산 → 내 몫. group이면 인원수로 나눠 원 단위 내림. */
export function personalShare(amount: number, mode: 'personal' | 'group', members: number): number {
  return mode === 'group' ? Math.floor(amount / Math.max(1, members)) : amount;
}

export function buildTrip(input: NewTripInput): { trip: Trip; budget: TripBudget; itinerary: ItineraryItem[] } {
  if (!isIsoDate(input.startDate) || !isIsoDate(input.endDate)) throw new TripSetupError('날짜를 2026-12-10처럼 입력해 주세요');
  const days = tripDayCount(input.startDate, input.endDate);
  if (days < 1) throw new TripSetupError('돌아오는 날이 출발일보다 빠를 수 없어요');
  if (days > MAX_DAYS) throw new TripSetupError(`여행 기간은 ${MAX_DAYS}일까지 만들 수 있어요`);
  const stops = planStops(input.stops ?? [], days);
  const codes = stops.length ? [...new Set(stops.map((s) => s.country))] : (input.destinations ?? []);
  const dests = codes.map((c) => findDestination(c)).filter((d): d is Destination => !!d);
  if (!dests.length) throw new TripSetupError('여행지를 하나 이상 골라 주세요');
  if (!Number.isInteger(input.totalBudget) || input.totalBudget < 0) throw new TripSetupError('예산은 0 이상의 숫자로 넣어 주세요');
  const base = input.baseCurrency ?? 'KRW';

  const names = (input.companions ?? []).map((n) => n.trim()).filter(Boolean).slice(0, 19);
  const members: TripMember[] = [{ id: input.userId, name: input.myName?.trim() || '나' }];
  names.forEach((n, i) => members.push({ id: `${input.userId}-m${i + 1}`, name: n.slice(0, 20) }));

  const mode = input.budgetMode ?? 'personal';
  const total = personalShare(input.totalBudget, mode, members.length);
  const reserve = Math.min(total, input.reserve ?? Math.floor((total * 0.1) / 1000) * 1000);
  const spendable = total - reserve;

  const nights = days - 1;
  const cityNames = [...new Set(stops.map((s) => s.city))];
  const place = cityNames.length ? (cityNames.length > 3 ? `${cityNames.slice(0, 3).join('·')} 외` : cityNames.join('·')) : dests.map((d) => d.name).join('·');
  const name = input.name?.trim().slice(0, 40) || `${place} ${nights ? `${nights}박 ` : ''}${days}일`;
  const localCurrencies = [...new Set(dests.map((d) => d.currency).filter((c) => c !== base))];

  const trip: Trip = {
    tripId: input.tripId ?? `trip-${Math.random().toString(36).slice(2, 10)}`,
    name,
    baseCurrency: base,
    startDate: input.startDate,
    days,
    utcOffsetMinutes: stops[0]?.utcOffsetMinutes ?? dests[0].utcOffsetMinutes,
    localCurrencies,
    members,
    foreignFeeRates: { default: localCurrencies.length ? (input.foreignFeeRate ?? 0.0125) : 0 },
    ...(stops.length ? { stops } : {}),
  };
  const defaultDaily = Math.floor((spendable * (DEFAULT_CATEGORY_SHARE['식비'] + DEFAULT_CATEGORY_SHARE['쇼핑'] + DEFAULT_CATEGORY_SHARE['기타'])) / days / 1000) * 1000;
  const budget: TripBudget = {
    total,
    reserve,
    categories: splitBudget(spendable),
    daily: {},
    defaultDaily,
    plannedDailyDiscretionary: Math.floor(defaultDaily / 2 / 1000) * 1000,
    entry: { mode, amount: input.totalBudget, members: members.length },
  };
  return { trip, budget, itinerary: skeletonItinerary(trip) };
}

/** 여행 전·중·후 (현지 날짜 기준). */
export function tripPhase(trip: Pick<Trip, 'startDate' | 'days' | 'utcOffsetMinutes'>, nowIso: string): { phase: 'before' | 'during' | 'after'; daysUntil: number; day: number } {
  const local = new Date(Date.parse(nowIso) + trip.utcOffsetMinutes * 60000).toISOString().slice(0, 10);
  const idx = tripDayCount(trip.startDate, local) - 1;
  if (idx < 0) return { phase: 'before', daysUntil: -idx, day: 0 };
  if (idx >= trip.days) return { phase: 'after', daysUntil: 0, day: trip.days - 1 };
  return { phase: 'during', daysUntil: 0, day: idx };
}
