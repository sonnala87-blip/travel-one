/**
 * 자동 여행 추천: 예산·날짜·나라·도시·인원만 받아 항공편 → 호텔 → 관광 코스를 차례로 골라 준다.
 *
 * 흐름
 *   1. searchFlights(요청)          항공편 후보 (최저가·최단 시간·추천 표시)
 *   2. searchHotels(요청, 항공편)    고른 항공편의 도착·출발 날짜로 호텔 후보 (남은 예산에 맞는지 표시)
 *   3. buildCourses(요청, 항공편, 호텔, 장소, 도시 정보)
 *                                   테마별 코스 여러 개. 날마다 호텔에서 출발해 가까운 곳끼리 묶고
 *                                   (최근접 이웃 + 2-opt로 이동 거리를 줄인 순서) 점심·저녁 맛집과 팁을 붙인다.
 *   4. courseItinerary(...)          고른 코스를 여행 일정(ItineraryItem 입력)으로 바꾼다.
 *
 * 항공·호텔·장소 검색은 Provider 인터페이스 뒤에 있다. 지금은 예시 데이터(Mock*Provider)만 있고,
 * 실제 검색은 서버가 SerpApi(구글 항공권·호텔·지도)로 하고(serpapi.ts), 앱은 서버를 부르는 Provider를 쓴다.
 * 금액은 모두 원(KRW).
 */
import { CITY_INFO, CITY_PLACES, SAMPLE_MENUS, type CityInfo, type MenuItem, type Place, type PlaceKind } from './autoPlanData.js';
import { festivalPlace, festivalsOn, isClosedOn, offSeason, regionFor, seasonAlternatives, seasonScore, type PlaceDataLevel, type RegionData } from './regionData.js';
import { findDestination, isIsoDate, tripDayCount } from './tripSetup.js';
import { learnPreferences, placeNameOf, rankCoursesByHistory, type TripRecord } from './tripHistory.js';
import { applyPlanPrefs, type PlanPrefs } from './tripRecap.js';

export type { CityInfo, MenuItem, Place, PlaceKind } from './autoPlanData.js';
export { CITY_INFO, CITY_PLACES, SAMPLE_MENUS } from './autoPlanData.js';

export class AutoPlanError extends Error {}

// ───────────────────────── 입력 ─────────────────────────

export interface PlanRequest {
  /** DESTINATIONS의 code. */
  country: string;
  city: string;
  /** 출발일 (YYYY-MM-DD). */
  startDate: string;
  /** 돌아오는 날 (YYYY-MM-DD). */
  endDate: string;
  /** 인원 수 (나 포함). */
  travelers: number;
  /** 일행 전체 예산 (원). 항공·숙박·현지 경비 모두 포함. */
  budget: number;
  /** 출발 공항. 기본 ICN. */
  origin?: string;
}

const MAX_TRAVELERS = 9;
const MAX_PLAN_DAYS = 14;

/** 입력 검사. 문제가 있으면 AutoPlanError. */
export function validatePlanRequest(req: PlanRequest): { days: number; nights: number } {
  if (!findDestination(req.country)) throw new AutoPlanError('나라를 골라 주세요');
  if (!req.city?.trim()) throw new AutoPlanError('도시를 골라 주세요');
  if (!isIsoDate(req.startDate) || !isIsoDate(req.endDate)) throw new AutoPlanError('날짜를 2026-12-10처럼 입력해 주세요');
  const days = tripDayCount(req.startDate, req.endDate);
  if (days < 2) throw new AutoPlanError('돌아오는 날은 출발일 다음 날 이후로 골라 주세요');
  if (days > MAX_PLAN_DAYS) throw new AutoPlanError(`자동 추천은 ${MAX_PLAN_DAYS}일까지 할 수 있어요`);
  if (!Number.isInteger(req.travelers) || req.travelers < 1 || req.travelers > MAX_TRAVELERS) throw new AutoPlanError(`인원은 1~${MAX_TRAVELERS}명으로 넣어 주세요`);
  if (!Number.isFinite(req.budget) || req.budget <= 0) throw new AutoPlanError('예산을 넣어 주세요');
  return { days, nights: days - 1 };
}

// ───────────────────────── 결과 타입 ─────────────────────────

export interface FlightLeg {
  flightNo: string;
  from: string;
  to: string;
  /** 현지 시각 'YYYY-MM-DDTHH:MM' (출발지 기준). */
  departAt: string;
  /** 현지 시각 'YYYY-MM-DDTHH:MM' (도착지 기준). */
  arriveAt: string;
  durationMin: number;
  stops: number;
}

export interface FlightOffer {
  id: string;
  airline: string;
  outbound: FlightLeg;
  inbound: FlightLeg;
  /** 1인 왕복 (원, 세금 포함). */
  pricePerPerson: number;
  /** 일행 전체 (원). */
  totalPrice: number;
  baggage: string;
  cabin: string;
  seatsLeft: number;
  /** 어디서 찾은 값인지 (예시 데이터면 '예시'). */
  provider: string;
  /** 최저가·최단 시간·추천 등 (searchFlights가 붙인다). */
  tags: string[];
  /** 예산 대비 항공권 비율 (searchFlights가 붙인다). */
  budgetShare?: number;
  /** 예약 사이트 주소 (검색 결과에 있으면). 없으면 flightSearchUrl로 검색 링크. */
  bookingUrl?: string;
  /** 국내 여행 이동 수단 (항공편이 아닐 때). 'none'은 이동 필요 없음. */
  mode?: DomesticMode;
  /** 아직 표를 안 정하고 넘어간 자리표시 (일정에 교통편을 넣지 않는다). */
  skipped?: boolean;
}

/** 국내 여행 이동 수단 (Son 2026-12-17: 국내는 항공편 대신 고른다). */
export type DomesticMode = 'SRT' | 'KTX' | '새마을' | '고속버스' | '자차' | '도보' | '배' | 'none';
export const DOMESTIC_MODE_LABEL: Record<DomesticMode, string> = { SRT: 'SRT', KTX: 'KTX', 새마을: '새마을호', 고속버스: '고속버스', 자차: '자차', 도보: '도보', 배: '배', none: '이동 필요 없음' };
export const DOMESTIC_MODE_ICON: Record<DomesticMode, string> = { SRT: '🚄', KTX: '🚅', 새마을: '🚆', 고속버스: '🚌', 자차: '🚗', 도보: '🚶', 배: '⛴️', none: '🏠' };

/** 국내 도시(서울 출발 기준) 편도 [분, 1인 요금(자차는 차 한 대 기름값·통행료)]. 예시 값이라 실제와 다를 수 있다. */
const DOMESTIC_TABLE: Record<string, Partial<Record<DomesticMode, [number, number]>>> = {
  부산: { SRT: [150, 52_600], KTX: [160, 59_800], 새마을: [330, 42_600], 고속버스: [260, 34_000], 자차: [300, 80_000] },
  강릉: { KTX: [115, 27_600], 고속버스: [160, 18_000], 자차: [170, 45_000] },
  경주: { SRT: [130, 45_000], KTX: [125, 49_300], 고속버스: [225, 26_000], 자차: [240, 65_000] },
  여수: { SRT: [170, 46_000], KTX: [175, 47_200], 고속버스: [270, 33_000], 자차: [270, 75_000] },
  전주: { SRT: [100, 30_000], KTX: [100, 34_500], 새마을: [200, 24_000], 고속버스: [165, 17_000], 자차: [170, 45_000] },
  속초: { 고속버스: [150, 23_000], 자차: [170, 45_000] },
  대구: { SRT: [105, 37_400], KTX: [110, 43_500], 새마을: [220, 31_000], 고속버스: [220, 27_000], 자차: [230, 60_000] },
  대전: { SRT: [60, 20_100], KTX: [60, 23_700], 새마을: [115, 16_000], 고속버스: [120, 16_000], 자차: [130, 33_000] },
  군산: { 새마을: [185, 24_000], 고속버스: [150, 20_000], 자차: [160, 42_000] },
  '통영·거제': { 고속버스: [255, 37_000], 자차: [260, 75_000] },
  '공주·부여': { KTX: [65, 25_100], 고속버스: [95, 13_000], 자차: [110, 30_000] },
  '태안·보령': { 고속버스: [135, 16_000], 자차: [140, 36_000] },
  '단양·제천': { KTX: [80, 20_000], 고속버스: [135, 17_000], 자차: [135, 36_000] },
  '정선·평창': { KTX: [90, 21_000], 고속버스: [170, 22_000], 자차: [160, 42_000] },
  춘천: { 고속버스: [75, 9_000], 자차: [90, 20_000] },
  '가평·양평': { 고속버스: [80, 9_000], 자차: [75, 15_000] },
  파주: { 고속버스: [60, 3_000], 자차: [50, 10_000] },
  인천: { 자차: [60, 12_000] },
  '수원·용인': { 고속버스: [60, 3_000], 자차: [55, 10_000] },
  울산: { SRT: [130, 46_000], KTX: [140, 53_500], 고속버스: [255, 33_000], 자차: [270, 75_000] },
  '동해·삼척': { KTX: [160, 31_300], 고속버스: [190, 20_000], 자차: [190, 52_000] },
  청주: { KTX: [50, 18_500], 고속버스: [100, 11_000], 자차: [110, 28_000] },
  '광주·담양': { SRT: [100, 40_700], KTX: [110, 46_800], 고속버스: [210, 27_000], 자차: [220, 60_000] },
  '목포·신안': { SRT: [135, 46_500], KTX: [150, 52_800], 고속버스: [230, 31_000], 자차: [250, 70_000] },
  '순천·광양·보성': { SRT: [150, 40_000], KTX: [160, 44_300], 고속버스: [230, 30_000], 자차: [250, 68_000] },
  '해남·완도·진도': { 고속버스: [290, 40_000], 자차: [300, 80_000] },
  '포항·영덕': { SRT: [140, 46_000], KTX: [150, 53_600], 고속버스: [240, 32_000], 자차: [260, 70_000] },
  '안동·영주': { KTX: [125, 25_100], 고속버스: [170, 19_000], 자차: [180, 50_000] },
  '남해·하동·사천': { 고속버스: [270, 35_000], 자차: [270, 75_000] },
  '진주·산청': { SRT: [205, 50_000], KTX: [215, 57_600], 고속버스: [220, 28_000], 자차: [230, 65_000] },
  '창원·진해': { SRT: [180, 46_000], KTX: [180, 53_200], 고속버스: [240, 34_000], 자차: [250, 70_000] },
  '남원·지리산': { SRT: [130, 35_000], KTX: [125, 39_000], 고속버스: [190, 21_000], 자차: [210, 58_000] },
  '정읍·부안·고창': { SRT: [90, 33_000], KTX: [95, 38_600], 고속버스: [170, 20_000], 자차: [180, 50_000] },
  울릉도: { 배: [480, 110_000] },
  서울: { 자차: [40, 10_000], 도보: [30, 0] },
};
const DOMESTIC_DEFAULT: Partial<Record<DomesticMode, [number, number]>> = { KTX: [150, 40_000], 고속버스: [200, 25_000], 자차: [200, 50_000] };

/** 국내 여행인데 항공이 아닌 이동 수단으로 고르는 곳인지 (제주는 항공편 그대로). */
export const isDomesticGround = (req: Pick<PlanRequest, 'country' | 'city'>) => req.country === 'KR' && req.city !== '제주';

/**
 * 국내 이동 수단 후보: SRT·KTX·새마을·고속버스·자차·(서울이면 도보)·이동 필요 없음.
 * 항공편과 같은 모양(FlightOffer)이라 호텔·코스 단계가 그대로 쓴다. 가는 날 9시 출발, 오는 날 17시 출발.
 */
export function domesticTransport(req: PlanRequest): FlightOffer[] {
  const table = DOMESTIC_TABLE[req.city] ?? DOMESTIC_DEFAULT;
  const add = (date: string, hhmm: string, min: number) => {
    const t = Date.parse(`${date}T${hhmm}:00Z`) + min * 60000;
    return new Date(t).toISOString().slice(0, 16);
  };
  const order: DomesticMode[] = ['SRT', 'KTX', '새마을', '고속버스', '자차', '도보', '배'];
  const out: FlightOffer[] = [];
  for (const mode of order) {
    const v = table[mode];
    if (!v) continue;
    const [min, fare] = v;
    const car = mode === '자차';
    // 배는 오래 걸려서 오전에 나와야 그날 안에 돌아온다
    const home = mode === '배' ? '10:00' : '17:00';
    // 자차는 차 한 대 왕복, 나머지는 1인 왕복
    const total = car ? fare * 2 : fare * 2 * req.travelers;
    out.push({
      id: `kr-${mode}`,
      airline: DOMESTIC_MODE_LABEL[mode],
      outbound: { flightNo: '', from: '서울', to: req.city, departAt: `${req.startDate}T09:00`, arriveAt: add(req.startDate, '09:00', min), durationMin: min, stops: 0 },
      inbound: { flightNo: '', from: req.city, to: '서울', departAt: `${req.endDate}T${home}`, arriveAt: add(req.endDate, home, min), durationMin: min, stops: 0 },
      pricePerPerson: Math.round(total / req.travelers),
      totalPrice: total,
      baggage: '',
      cabin: car ? '기름값·통행료 (차 한 대)' : mode === '도보' ? '' : mode === '배' ? '항구까지 버스 포함' : mode === '고속버스' ? '' : '일반실',
      seatsLeft: 0,
      provider: '예시',
      tags: [],
      mode,
      budgetShare: req.budget > 0 ? total / req.budget : 0,
    });
  }
  out.push({
    id: 'kr-none',
    airline: DOMESTIC_MODE_LABEL.none,
    outbound: { flightNo: '', from: req.city, to: req.city, departAt: `${req.startDate}T09:00`, arriveAt: `${req.startDate}T09:00`, durationMin: 0, stops: 0 },
    inbound: { flightNo: '', from: req.city, to: req.city, departAt: `${req.endDate}T20:00`, arriveAt: `${req.endDate}T20:00`, durationMin: 0, stops: 0 },
    pricePerPerson: 0,
    totalPrice: 0,
    baggage: '',
    cabin: '',
    seatsLeft: 0,
    provider: '예시',
    tags: [],
    mode: 'none',
    budgetShare: 0,
  });
  // 가장 싼 것·가장 빠른 것 표시 (이동 필요 없음·도보 빼고)
  const real = out.filter((f) => f.mode !== 'none' && f.mode !== '도보');
  const cheap = [...real].sort((a, b) => a.totalPrice - b.totalPrice)[0];
  const fast = [...real].sort((a, b) => a.outbound.durationMin - b.outbound.durationMin)[0];
  if (cheap) cheap.tags.push('최저가');
  if (fast && fast !== cheap) fast.tags.push('최단 시간');
  return out;
}

export interface HotelQuery {
  country: string;
  city: string;
  checkIn: string;
  checkOut: string;
  travelers: number;
  rooms: number;
}

export interface HotelOffer {
  id: string;
  name: string;
  area: string;
  areaNote?: string;
  lat: number;
  lng: number;
  stars: number;
  /** 10점 만점 평점. */
  rating: number;
  reviewCount: number;
  /** 1박 1실 (원). */
  nightlyRate: number;
  rooms: number;
  nights: number;
  checkIn: string;
  checkOut: string;
  /** 전체 숙박비 (원) = 1박 요금 × 박 수 × 객실 수. */
  totalPrice: number;
  /** 시내 중심까지 (km). */
  distanceKm: number;
  amenities: string[];
  freeCancel: boolean;
  emoji: string;
  provider: string;
  tags: string[];
  /** 항공권을 뺀 남은 예산으로 감당되는지 (searchHotels가 붙인다). */
  fitsBudget?: boolean;
  /** 예약 사이트 주소 (검색 결과에 있으면). 없으면 hotelSearchUrl로 검색 링크. */
  bookingUrl?: string;
  /** 조사할 때 확인한 최저가면 그 기준 (예: '2026-12-26 조회 …'). 고른 날짜의 요금이 아니다. */
  priceBasis?: string;
  /** 가격을 확인하지 못해 예산에만 넣은 어림값 (성급 기준). */
  priceEstimated?: boolean;
}

// ───────────────────────── Provider ─────────────────────────

export interface FlightSearchProvider {
  readonly name: string;
  searchFlights(req: PlanRequest): Promise<FlightOffer[]>;
}

export interface HotelSearchProvider {
  readonly name: string;
  searchHotels(q: HotelQuery): Promise<HotelOffer[]>;
}

export interface PlaceSearchProvider {
  readonly name: string;
  /** 관광지·맛집·카페 등. */
  searchPlaces(q: { country: string; city: string }): Promise<Place[]>;
  /** 공항·교통·팁·전압 같은 도시 정보. */
  cityInfo(q: { country: string; city: string }): Promise<CityInfo>;
}

export interface TravelProviders {
  flights: FlightSearchProvider;
  hotels: HotelSearchProvider;
  places: PlaceSearchProvider;
}

// ───────────────────────── 예시 데이터 Provider ─────────────────────────

/** 문자열 → 고정된 난수열 (같은 입력이면 같은 예시 결과). */
function seeded(key: string): () => number {
  let h = 1779033703 ^ key.length;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round100 = (n: number) => Math.round(n / 100) * 100;
const round1000 = (n: number) => Math.round(n / 1000) * 1000;

/** 나라별 인천 출발 비행 시간·운임·객실 요금 (목록에 없는 도시용). */
const COUNTRY_DEFAULTS: Record<string, { flightMin: number; baseFare: number; baseRoom: number; transitFare: number; airlines: string[] }> = {
  JP: { flightMin: 120, baseFare: 300_000, baseRoom: 110_000, transitFare: 2000, airlines: ['대한항공', '아시아나항공', '제주항공', '진에어', '티웨이항공'] },
  TW: { flightMin: 150, baseFare: 310_000, baseRoom: 100_000, transitFare: 1200, airlines: ['대한항공', '중화항공', '에바항공', '티웨이항공'] },
  VN: { flightMin: 300, baseFare: 380_000, baseRoom: 80_000, transitFare: 4000, airlines: ['대한항공', '베트남항공', '비엣젯항공', '제주항공'] },
  TH: { flightMin: 340, baseFare: 420_000, baseRoom: 85_000, transitFare: 2000, airlines: ['대한항공', '타이항공', '제주항공', '진에어'] },
  PH: { flightMin: 280, baseFare: 380_000, baseRoom: 90_000, transitFare: 3000, airlines: ['대한항공', '필리핀항공', '세부퍼시픽', '제주항공'] },
  SG: { flightMin: 390, baseFare: 520_000, baseRoom: 190_000, transitFare: 2000, airlines: ['대한항공', '싱가포르항공', '스쿠트'] },
  MY: { flightMin: 390, baseFare: 480_000, baseRoom: 90_000, transitFare: 2000, airlines: ['대한항공', '말레이시아항공', '에어아시아'] },
  ID: { flightMin: 420, baseFare: 620_000, baseRoom: 110_000, transitFare: 3000, airlines: ['대한항공', '가루다인도네시아', '제주항공'] },
  HK: { flightMin: 220, baseFare: 360_000, baseRoom: 160_000, transitFare: 1500, airlines: ['대한항공', '캐세이퍼시픽', '홍콩익스프레스'] },
  CN: { flightMin: 130, baseFare: 330_000, baseRoom: 90_000, transitFare: 1000, airlines: ['대한항공', '중국동방항공', '중국남방항공'] },
  GU: { flightMin: 260, baseFare: 450_000, baseRoom: 230_000, transitFare: 5000, airlines: ['대한항공', '제주항공', '진에어'] },
  'US-HI': { flightMin: 520, baseFare: 1_150_000, baseRoom: 300_000, transitFare: 4000, airlines: ['대한항공', '하와이안항공', '에어프레미아'] },
  'US-W': { flightMin: 660, baseFare: 1_300_000, baseRoom: 260_000, transitFare: 4000, airlines: ['대한항공', '아시아나항공', '에어프레미아', '유나이티드항공'] },
  'US-E': { flightMin: 840, baseFare: 1_550_000, baseRoom: 320_000, transitFare: 4000, airlines: ['대한항공', '아시아나항공', '델타항공'] },
  CA: { flightMin: 620, baseFare: 1_250_000, baseRoom: 220_000, transitFare: 4000, airlines: ['대한항공', '에어캐나다'] },
  AU: { flightMin: 620, baseFare: 1_050_000, baseRoom: 210_000, transitFare: 4500, airlines: ['대한항공', '콴타스항공', '젯스타'] },
  GB: { flightMin: 870, baseFare: 1_450_000, baseRoom: 260_000, transitFare: 5000, airlines: ['대한항공', '아시아나항공', '영국항공'] },
  FR: { flightMin: 840, baseFare: 1_350_000, baseRoom: 220_000, transitFare: 3500, airlines: ['대한항공', '에어프랑스', '아시아나항공'] },
  IT: { flightMin: 800, baseFare: 1_350_000, baseRoom: 200_000, transitFare: 3000, airlines: ['대한항공', '아시아나항공', 'ITA항공'] },
  ES: { flightMin: 860, baseFare: 1_350_000, baseRoom: 180_000, transitFare: 3000, airlines: ['대한항공', '아시아나항공', '이베리아항공'] },
  DE: { flightMin: 840, baseFare: 1_300_000, baseRoom: 190_000, transitFare: 4000, airlines: ['대한항공', '루프트한자', '아시아나항공'] },
  CZ: { flightMin: 820, baseFare: 1_300_000, baseRoom: 150_000, transitFare: 2000, airlines: ['대한항공', '체코항공'] },
  CH: { flightMin: 840, baseFare: 1_500_000, baseRoom: 300_000, transitFare: 6000, airlines: ['대한항공', '스위스항공'] },
  KR: { flightMin: 65, baseFare: 120_000, baseRoom: 120_000, transitFare: 1500, airlines: ['대한항공', '아시아나항공', '제주항공', '진에어'] },
};

const AIRLINE_CODE: Record<string, string> = {
  대한항공: 'KE', 아시아나항공: 'OZ', 제주항공: '7C', 진에어: 'LJ', 티웨이항공: 'TW', 피치항공: 'MM', 에어프레미아: 'YP', 집에어: 'ZG', 에어부산: 'BX',
  베트남항공: 'VN', 비엣젯항공: 'VJ', 타이항공: 'TG', 중화항공: 'CI', 에바항공: 'BR', 에어프랑스: 'AF', 필리핀항공: 'PR', 세부퍼시픽: '5J',
  싱가포르항공: 'SQ', 스쿠트: 'TR', 말레이시아항공: 'MH', 에어아시아: 'D7', 가루다인도네시아: 'GA', 캐세이퍼시픽: 'CX', 홍콩익스프레스: 'UO',
  중국동방항공: 'MU', 중국남방항공: 'CZ', 하와이안항공: 'HA', 유나이티드항공: 'UA', 델타항공: 'DL', 에어캐나다: 'AC', 콴타스항공: 'QF', 젯스타: 'JQ',
  영국항공: 'BA', ITA항공: 'AZ', 이베리아항공: 'IB', 루프트한자: 'LH', 체코항공: 'OK', 스위스항공: 'LX',
};
const LOW_COST = new Set(['제주항공', '진에어', '티웨이항공', '피치항공', '집에어', '에어부산', '비엣젯항공', '세부퍼시픽', '스쿠트', '에어아시아', '홍콩익스프레스', '젯스타']);

/** 목록에 없는 도시: 나라 기본값으로 도시 정보를 만든다 (장소 좌표는 가상). */
function syntheticCityInfo(country: string, city: string): CityInfo {
  const d = COUNTRY_DEFAULTS[country] ?? COUNTRY_DEFAULTS.JP;
  const r = seeded(`city:${country}:${city}`);
  const center = { lat: 10 + r() * 40, lng: 100 + r() * 40 };
  const off = (dx: number, dy: number) => ({ lat: center.lat + dy, lng: center.lng + dx });
  return {
    airport: 'XXX',
    airportName: `${city} 공항`,
    flightMin: d.flightMin,
    airportTransfer: `공항에서 ${city} 시내까지 대중교통·택시로 약 40분`,
    airportTransferMin: 50,
    center,
    transitFare: d.transitFare,
    transitTip: '도착하면 교통카드나 1일권을 먼저 사 두면 편해요.',
    tipping: '현지 관습을 확인해 주세요.',
    plug: '전압과 플러그 모양을 미리 확인해 주세요.',
    emergency: '현지 긴급번호를 확인해 주세요. 영사콜센터 +82-2-3210-0404',
    weather: '떠나기 전 일기예보를 확인해 주세요.',
    phrases: [],
    hotelAreas: [
      { name: '시내 중심', ...off(0.003, 0.002), note: '관광지 도보권' },
      { name: '기차역 주변', ...off(-0.012, -0.006), note: '교통 편리' },
      { name: '강변', ...off(0.01, -0.01), note: '조용한 분위기' },
    ],
    airlines: d.airlines,
    baseFare: d.baseFare,
    baseRoom: d.baseRoom,
  };
}

/** 목록에 없는 도시: 이름만 다른 가상 장소 (실제 장소 아님). */
function syntheticPlaces(city: string, info: CityInfo): Place[] {
  const r = seeded(`places:${city}`);
  const at = () => ({ lat: info.center.lat + (r() - 0.5) * 0.05, lng: info.center.lng + (r() - 0.5) * 0.06 });
  const mk = (id: string, name: string, kind: PlaceKind, durationMin: number, cost: number, popularity: number, emoji: string, extra: Partial<Place> = {}): Place => ({ id: `syn-${id}`, name: `${city} ${name} (예시)`, kind, area: name, durationMin, cost, popularity, emoji, ...at(), ...extra });
  return [
    mk('old', '구시가지', 'sight', 90, 0, 5, '🏘️', { hours: '종일' }),
    mk('view', '전망대', 'sight', 60, 15000, 4, '🌆', { hours: '10:00~22:00' }),
    mk('museum', '시립 박물관', 'sight', 90, 12000, 4, '🏛️', { hours: '09:00~18:00' }),
    mk('temple', '대표 사원·성당', 'sight', 50, 0, 4, '⛪', { hours: '08:00~18:00' }),
    mk('park', '중앙 공원', 'nature', 60, 0, 3, '🌳', { hours: '종일' }),
    mk('river', '강변 산책로', 'nature', 50, 0, 3, '🌉', { hours: '종일' }),
    mk('market', '중앙 시장', 'market', 70, 10000, 4, '🛒', { hours: '08:00~18:00' }),
    mk('street', '쇼핑 거리', 'shopping', 80, 0, 3, '🛍️', { hours: '11:00~21:00' }),
    mk('night', '야시장', 'night', 70, 10000, 4, '🌙', { hours: '18:00~23:00' }),
    mk('f1', '현지 대표 식당', 'food', 60, 18000, 4, '🍽️', { note: '지역 대표 요리', rating: 4.3 }),
    mk('f2', '시장 먹거리 골목', 'food', 40, 10000, 4, '🍢', { note: '길거리 음식', rating: 4.1 }),
    mk('f3', '오래된 노포', 'food', 50, 15000, 3, '🍲', { note: '현지인 단골집', rating: 4.2 }),
    mk('f4', '전망 좋은 레스토랑', 'food', 80, 40000, 4, '🥂', { note: '코스 요리', rating: 4.4 }),
    mk('f5', '가성비 국수집', 'food', 30, 8000, 3, '🍜', { note: '국수', rating: 4.0 }),
    mk('c1', '로스터리 카페', 'cafe', 40, 7000, 3, '☕', { note: '스페셜티 커피', rating: 4.3 }),
  ];
}

export function cityInfoFor(country: string, city: string): CityInfo {
  const region = regionFor(country, city);
  const base = CITY_INFO[city] ?? (country === 'KR' ? domesticCityInfo(city) : syntheticCityInfo(country, city));
  if (!region) return base;
  // 조사한 도시: 가상 좌표 대신 실제 중심을 쓴다
  const moved = CITY_INFO[city] ? base : { ...base, center: region.center, hotelAreas: base.hotelAreas.map((a) => ({ ...a, lat: a.lat - base.center.lat + region.center.lat, lng: a.lng - base.center.lng + region.center.lng })) };
  return moved;
}

/** 국내 도시: 팁·전압·긴급번호는 어디나 같다 (나머지는 목록에 없는 도시 기본값). */
function domesticCityInfo(city: string): CityInfo {
  return {
    ...syntheticCityInfo('KR', city),
    transitTip: '쓰던 교통카드를 그대로 쓰면 돼요. 버스 간격이 긴 곳은 시간표를 미리 보세요.',
    tipping: '팁 문화가 없어요.',
    plug: '220V, 집에서 쓰는 충전기를 그대로 써요.',
    emergency: '경찰 112 · 구급·소방 119 · 관광 안내 1330',
  };
}

/** 이 도시 장소 자료가 얼마나 믿을 만한지: 조사함 / 이름만 실제인 예시 / 이름까지 가상인 예시. */
export function placeDataLevel(country: string, city: string): PlaceDataLevel {
  return regionFor(country, city) ? 'checked' : CITY_PLACES[city] ? 'rough' : 'made-up';
}

/**
 * 도시의 장소 목록 (조사한 도시는 그 자료, 아니면 예시 데이터). 대표 메뉴와 동네 수준의 대략적인 주소를 붙인다.
 * 연락처·이메일·사진은 실제 장소 API(Google Places 등)가 붙어야 채워진다.
 */
export function placesFor(country: string, city: string): Place[] {
  const info = cityInfoFor(country, city);
  const prefix = info.addressPrefix ?? `${findDestination(country)?.name ?? ''} ${city}`.trim();
  return (regionFor(country, city)?.places ?? CITY_PLACES[city] ?? syntheticPlaces(city, info)).map((p) => ({
    ...p,
    // 밥값을 확인하지 못한 식당은 0원이 아니라 보통 한 끼 값으로 예산에 넣는다 (화면에는 '예상'으로)
    ...(p.costUnknown && p.kind === 'food' ? { cost: round1000(info.transitFare * 8) } : {}),
    ...(p.address ? {} : { address: `${prefix} ${p.area} 일대`, approximateAddress: true }),
    ...(p.menu || !SAMPLE_MENUS[p.id] ? {} : { menu: SAMPLE_MENUS[p.id] }),
  }));
}

// ───────────────────────── 지도·거리뷰·길찾기 링크 (키 없이 열리는 Google 지도 URL) ─────────────────────────

type LatLng = { lat: number; lng: number };
const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** 지도에서 장소 보기. 이름(예: '오사카성 오사카')을 주면 가게 정보·사진·리뷰까지 나오고, 좌표만 주면 그 자리에 핀을 꽂는다. */
export function mapUrl(q: string | LatLng): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(typeof q === 'string' ? q : ll(q))}`;
}

/** 그 자리의 거리뷰 (가게 간판·건물 모습). */
export function streetViewUrl(p: LatLng): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll(p)}`;
}

/** 앞 장소에서 이 장소까지 길찾기 (내비). */
export function directionsUrl(from: LatLng | string, to: LatLng | string, mode: Travel['mode'] | '항공' = '대중교통'): string {
  const travelmode = mode === '도보' ? 'walking' : mode === '택시' ? 'driving' : 'transit';
  const enc = (x: LatLng | string) => encodeURIComponent(typeof x === 'string' ? x : ll(x));
  return `https://www.google.com/maps/dir/?api=1&origin=${enc(from)}&destination=${enc(to)}&travelmode=${travelmode}`;
}

/** 웹 검색 (교통 패스·날씨 등). */
export const searchUrl = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

/** 예시 데이터가 실제 장소로 준비된 도시. 나머지는 가상 장소로 코스를 만든다. */
export const SAMPLE_PLAN_CITIES = Object.keys(CITY_PLACES);

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(Math.round(min) % 60)}`;
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** 'YYYY-MM-DD' + 분 → 'YYYY-MM-DDTHH:MM' (분이 하루를 넘으면 날짜도 넘긴다). */
function stamp(date: string, minutes: number): string {
  const dayShift = Math.floor(minutes / 1440);
  return `${addDaysIso(date, dayShift)}T${hhmm(((minutes % 1440) + 1440) % 1440)}`;
}

/** 'YYYY-MM-DDTHH:MM' → 그 날의 분. */
export const minutesOf = (stampIso: string) => Number(stampIso.slice(11, 13)) * 60 + Number(stampIso.slice(14, 16));

/** 국내선은 김포, 국제선은 인천에서 출발한다고 본다. */
const homeAirport = (country: string) => (country === 'KR' ? 'GMP' : 'ICN');

export class MockFlightProvider implements FlightSearchProvider {
  readonly name = '예시';
  async searchFlights(req: PlanRequest): Promise<FlightOffer[]> {
    const info = cityInfoFor(req.country, req.city);
    const dest = findDestination(req.country);
    const offsetDiff = (dest?.utcOffsetMinutes ?? 540) - 540; // 도착지 − 한국 (분)
    const r = seeded(`flights:${req.city}:${req.startDate}:${req.endDate}`);
    const outSlots = [7 * 60 + 30, 9 * 60 + 5, 11 * 60 + 20, 14 * 60 + 40, 17 * 60 + 55, 20 * 60 + 10];
    const backSlots = [8 * 60 + 15, 11 * 60 + 40, 13 * 60 + 50, 16 * 60 + 30, 19 * 60 + 20, 21 * 60 + 45];
    const origin = req.origin ?? homeAirport(req.country);
    const airlines = info.airlines.slice(0, 6);
    return airlines.map((airline, i) => {
      const lcc = LOW_COST.has(airline);
      const out = outSlots[(i * 2 + Math.floor(r() * 3)) % outSlots.length];
      const back = backSlots[(i * 3 + Math.floor(r() * 3)) % backSlots.length];
      const dur = info.flightMin + Math.round((r() - 0.5) * 20);
      const code = AIRLINE_CODE[airline] ?? 'XX';
      // 낮 시간 출발은 비싸고, 아침 일찍·밤 늦게는 싸다
      const timeFactor = (t: number) => (t < 9 * 60 || t > 19 * 60 ? 0.9 : 1.05);
      const price = round100(info.baseFare * (lcc ? 0.82 : 1.18) * timeFactor(out) * timeFactor(back) * (0.92 + r() * 0.2));
      const outbound: FlightLeg = { flightNo: `${code}${100 + Math.floor(r() * 800)}`, from: origin, to: info.airport, departAt: stamp(req.startDate, out), arriveAt: stamp(req.startDate, out + dur + offsetDiff), durationMin: dur, stops: 0 };
      const backDur = dur + Math.round((r() - 0.5) * 30);
      const inbound: FlightLeg = { flightNo: `${code}${100 + Math.floor(r() * 800)}`, from: info.airport, to: origin, departAt: stamp(req.endDate, back), arriveAt: stamp(req.endDate, back + backDur - offsetDiff), durationMin: backDur, stops: 0 };
      return {
        id: `fl-${code}-${i}`,
        airline,
        outbound,
        inbound,
        pricePerPerson: price,
        totalPrice: price * req.travelers,
        baggage: lcc ? '기내 10kg · 위탁 15kg 유료' : '기내 10kg · 위탁 23kg 포함',
        cabin: '일반석',
        seatsLeft: 2 + Math.floor(r() * 9),
        provider: this.name,
        tags: [],
      };
    });
  }
}

const HOTEL_KINDS: Array<{ suffix: string; stars: number; factor: number; emoji: string; amenities: string[] }> = [
  { suffix: '그랜드 호텔', stars: 5, factor: 2.4, emoji: '🏰', amenities: ['조식', '수영장', '피트니스', '와이파이'] },
  { suffix: '시티 호텔', stars: 4, factor: 1.45, emoji: '🏨', amenities: ['조식', '피트니스', '와이파이'] },
  { suffix: '스테이션 인', stars: 3, factor: 1, emoji: '🏢', amenities: ['조식', '와이파이', '코인 세탁'] },
  { suffix: '부티크 스테이', stars: 4, factor: 1.3, emoji: '🛎️', amenities: ['와이파이', '루프톱 바'] },
  { suffix: '레지던스', stars: 3, factor: 1.15, emoji: '🏠', amenities: ['주방', '세탁기', '와이파이'] },
  { suffix: '호스텔', stars: 2, factor: 0.55, emoji: '🛏️', amenities: ['공용 라운지', '와이파이'] },
];

/** 가격을 모르는 실제 숙소: 성급별로 어림한 배수. */
const STAR_FACTOR: Record<number, number> = { 1: 0.5, 2: 0.6, 3: 1, 4: 1.4, 5: 2.3 };

/** 성급을 확인하지 못한 숙소: 널리 알려진 이름으로 예산용 등급만 어림한다 (화면에는 성급으로 보여 주지 않는다). */
const LUXURY_HOTEL = /banyan tree|st\.? regis|grand hyatt|park hyatt|intercontinental|인터컨티넨탈|shangri|four seasons|ritz.?carlton|\bW (?:taipei|seoul|osaka|hotel)|fauchon|sindhorn|신라호텔|롯데호텔|시그니엘|파라다이스|조선 ?팰리스|inspire entertainment|반얀트리/i;
const UPSCALE_HOTEL = /hilton|힐튼|hyatt|하얏트|ハイアット|marriott|메리어트|sheraton|쉐라톤|autograph|le m[ée]ridien|crown ?e? plaza|크라운 ?플라자|doubletree|double tree|courtyard|코트야드|novotel|노보텔|grand mercure|centara grand|stanford|스탠포드|royal park|로열 파크|melia|autograph|알펜시아|sono calm|소노캄|한화리조트|포레스트 리솜/i;
const BUDGET_HOTEL = /hostel|호스텔|게스트하우스|guest ?house|pocket hotel|hilton garden|tru by|ibis|toyoko|토요코|holiday inn express/i;
const guessStars = (name: string) => (BUDGET_HOTEL.test(name) ? (/hostel|호스텔|게스트하우스|guest ?house/i.test(name) ? 2 : 3) : LUXURY_HOTEL.test(name) ? 5 : UPSCALE_HOTEL.test(name) ? 4 : 3);

export class MockHotelProvider implements HotelSearchProvider {
  readonly name = '예시';
  async searchHotels(q: HotelQuery): Promise<HotelOffer[]> {
    const info = cityInfoFor(q.country, q.city);
    const nights = Math.max(1, tripDayCount(q.checkIn, q.checkOut) - 1);
    const known = regionFor(q.country, q.city)?.hotels ?? [];
    if (known.length >= 3)
      // 조사한 도시는 실제 숙소. 가격은 확인한 때의 1박 최저가라 고른 날짜와 다를 수 있다 (priceBasis로 알린다)
      return known.map((h, i) => ({ ...h, rate: h.priceFrom ?? round1000(info.baseRoom * (STAR_FACTOR[h.stars ?? guessStars(h.name)] ?? 1)), i })).map((h) => ({
        id: `rg-${h.i}`,
        name: h.name,
        area: h.area,
        ...(h.listedOnly ? { areaNote: '지도 등록만 확인한 곳' } : {}),
        lat: h.lat,
        lng: h.lng,
        stars: h.stars ?? 0,
        rating: 0,
        reviewCount: 0,
        nightlyRate: h.rate,
        rooms: q.rooms,
        nights,
        checkIn: q.checkIn,
        checkOut: q.checkOut,
        totalPrice: h.rate * nights * q.rooms,
        distanceKm: Math.round(haversineKm(info.center, h) * 10) / 10,
        amenities: [],
        freeCancel: false,
        emoji: '🏨',
        provider: '조사 자료',
        tags: [],
        ...(h.priceFrom ? { priceBasis: h.priceBasis ?? '조사할 때 확인한 가격' } : { priceBasis: '가격 확인 전', priceEstimated: true }),
      }));
    const r = seeded(`hotels:${q.city}:${q.checkIn}:${q.checkOut}`);
    const out: HotelOffer[] = [];
    info.hotelAreas.forEach((area, ai) => {
      for (let k = 0; k < 3; k++) {
        const kind = HOTEL_KINDS[(ai * 2 + k) % HOTEL_KINDS.length];
        const lat = area.lat + (r() - 0.5) * 0.006;
        const lng = area.lng + (r() - 0.5) * 0.006;
        const nightlyRate = round1000(info.baseRoom * kind.factor * (0.88 + r() * 0.25));
        const rating = Math.round((6.8 + kind.stars * 0.45 + r() * 1.2) * 10) / 10;
        out.push({
          id: `ht-${ai}-${k}`,
          name: `${area.name} ${kind.suffix}`,
          area: area.name,
          areaNote: area.note,
          lat,
          lng,
          stars: kind.stars,
          rating: Math.min(9.8, rating),
          reviewCount: 120 + Math.floor(r() * 3000),
          nightlyRate,
          rooms: q.rooms,
          nights,
          checkIn: q.checkIn,
          checkOut: q.checkOut,
          totalPrice: nightlyRate * nights * q.rooms,
          distanceKm: Math.round(haversineKm(info.center, { lat, lng }) * 10) / 10,
          amenities: kind.amenities,
          freeCancel: r() > 0.35,
          emoji: kind.emoji,
          provider: this.name,
          tags: [],
        });
      }
    });
    return out;
  }
}

export class MockPlaceProvider implements PlaceSearchProvider {
  readonly name = '예시';
  async searchPlaces(q: { country: string; city: string }): Promise<Place[]> {
    return placesFor(q.country, q.city);
  }
  async cityInfo(q: { country: string; city: string }): Promise<CityInfo> {
    return cityInfoFor(q.country, q.city);
  }
}

export function mockTravelProviders(): TravelProviders {
  return { flights: new MockFlightProvider(), hotels: new MockHotelProvider(), places: new MockPlaceProvider() };
}

// ───────────────────────── 1. 항공편 ─────────────────────────

/** 항공편 후보: 추천순 (가격·시간·현지 체류 시간을 함께 본다), 최저가·최단 시간·추천 표시. */
export async function searchFlights(req: PlanRequest, providers: Pick<TravelProviders, 'flights'> = mockTravelProviders()): Promise<FlightOffer[]> {
  validatePlanRequest(req);
  const list = (await providers.flights.searchFlights(req)).map((f) => ({ ...f, tags: [...f.tags], budgetShare: f.totalPrice / req.budget }));
  if (!list.length) return [];
  // 현지에서 쓸 수 있는 시간 (도착 ~ 귀국 출발)
  const stay = (f: FlightOffer) => (Date.parse(`${f.inbound.departAt}:00Z`) - Date.parse(`${f.outbound.arriveAt}:00Z`)) / 60000;
  const minPrice = Math.min(...list.map((f) => f.pricePerPerson));
  const maxStay = Math.max(...list.map(stay));
  const score = (f: FlightOffer) => (minPrice / f.pricePerPerson) * 0.6 + (stay(f) / maxStay) * 0.4;
  const cheapest = list.reduce((a, b) => (b.pricePerPerson < a.pricePerPerson ? b : a));
  const fastest = list.reduce((a, b) => (b.outbound.durationMin + b.inbound.durationMin < a.outbound.durationMin + a.inbound.durationMin ? b : a));
  const sorted = [...list].sort((a, b) => score(b) - score(a));
  sorted[0].tags.push('추천');
  cheapest.tags.push('최저가');
  if (fastest !== cheapest || list.length === 1) fastest.tags.push('최단 시간');
  const longestStay = list.reduce((a, b) => (stay(b) > stay(a) ? b : a));
  if (!longestStay.tags.length) longestStay.tags.push('현지 시간 최대');
  return sorted;
}

// ───────────────────────── 2. 호텔 ─────────────────────────

/** 숙박에 쓸 만한 예산 비율 (항공권을 뺀 나머지에서). 나머지는 식비·관광·교통. */
export const HOTEL_BUDGET_SHARE = 0.5;

/** 고른 항공편의 도착일~귀국일로 호텔 후보를 찾는다. 남은 예산에 맞는 곳 → 평점·위치 순. */
export async function searchHotels(req: PlanRequest, flight: FlightOffer, providers: Pick<TravelProviders, 'hotels'> = mockTravelProviders()): Promise<HotelOffer[]> {
  validatePlanRequest(req);
  const checkIn = flight.outbound.arriveAt.slice(0, 10);
  const checkOut = flight.inbound.departAt.slice(0, 10);
  if (tripDayCount(checkIn, checkOut) < 2) return [];
  const rooms = Math.ceil(req.travelers / 2);
  const list = (await providers.hotels.searchHotels({ country: req.country, city: req.city, checkIn, checkOut, travelers: req.travelers, rooms })).map((h) => ({ ...h, tags: [...h.tags] }));
  if (!list.length) return [];
  const cap = Math.max(0, req.budget - flight.totalPrice) * HOTEL_BUDGET_SHARE;
  for (const h of list) h.fitsBudget = h.totalPrice <= cap;
  // 섬·넓은 지역은 중심에서 먼 게 흠이 아니라서 거리 감점에 한도를 둔다. 평점이 없으면 보통으로 본다
  const score = (h: HotelOffer) => (h.rating || 8) - Math.min(h.distanceKm, 5) * 0.4 - Math.max(0, Math.min(h.distanceKm, 40) - 5) * 0.05 + h.stars * 0.15 + (h.fitsBudget ? 3 : 0) - (h.priceEstimated && h.areaNote ? 0.5 : 0);
  const sorted = list.sort((a, b) => score(b) - score(a));
  sorted[0].tags.push('추천');
  // 가격을 확인한 숙소끼리만 비교한다
  const priced = list.filter((h) => !h.priceEstimated);
  if (priced.length > 1 || priced.length === list.length) priced.reduce((a, b) => (b.totalPrice < a.totalPrice ? b : a)).tags.push('최저가');
  const top = list.reduce((a, b) => (b.rating > a.rating ? b : a));
  if (top.rating) top.tags.push('평점 최고');
  const near = list.reduce((a, b) => (b.distanceKm < a.distanceKm ? b : a));
  if (near.distanceKm <= 3) near.tags.push('중심가');
  return sorted;
}

// ───────────────────────── 3. 코스 ─────────────────────────

export type CourseTheme = 'classic' | 'food' | 'relaxed';

export interface Travel {
  mode: '도보' | '대중교통' | '택시';
  minutes: number;
  km: number;
  /** 1인 비용 (원). */
  cost: number;
}

export interface CourseStop {
  placeId?: string;
  name: string;
  kind: PlaceKind | 'hotel';
  emoji: string;
  area: string;
  /** 'HH:MM' */
  start: string;
  end: string;
  /** 1인 비용 (원). */
  cost: number;
  meal?: 'lunch' | 'dinner' | 'snack';
  note?: string;
  tip?: string;
  /** 갈 수는 있지만 제철이 아닐 때 알려 줄 말. */
  offSeason?: string;
  hours?: string;
  rating?: number;
  /** 앞 장소(또는 호텔)에서 오는 길. */
  travel?: Travel;
  lat: number;
  lng: number;
  address?: string;
  approximateAddress?: boolean;
  phone?: string;
  email?: string;
  website?: string;
  photoUrl?: string;
  menu?: MenuItem[];
  /** 요금을 확인하지 못했음 ('무료'가 아니다). */
  costUnknown?: boolean;
  /** 확인한 출처 주소. */
  source?: string;
}

/** 여행 정보 한 줄. 누르면 detail과 링크를 보여 준다. */
export interface CourseTip {
  icon: string;
  title: string;
  text: string;
  detail?: string[];
  links?: Array<{ label: string; url: string }>;
}

export interface CourseDay {
  /** 여행 일차 (0부터). */
  day: number;
  date: string;
  /** 이 날의 동네 요약 (예: '난바·신세카이'). */
  title: string;
  /** 이 날 설명 (도착일·귀국일 등). */
  note?: string;
  stops: CourseStop[];
  /** 호텔로 돌아가는 길. */
  backToHotel?: Travel;
  distanceKm: number;
  /** 1인 비용 (원). */
  cost: number;
}

export interface Course {
  id: string;
  theme: CourseTheme;
  title: string;
  emoji: string;
  summary: string;
  days: CourseDay[];
  /** 1인 현지 경비 (입장료·식사·교통, 원). */
  perPersonCost: number;
  /** 일행 전체 현지 경비 (원). */
  totalCost: number;
  totalDistanceKm: number;
  /** 대표 명소. */
  highlights: string[];
  /** 코스에 들어간 맛집 (중복 없이). */
  restaurants: CourseStop[];
  /** 추가 정보: 교통 패스·전압·팁·날씨 등. */
  tips: CourseTip[];
  /** 지난 여행 기록으로 추천하는 이유. */
  recommended?: string;
  /** 같은 동선을 얼마나 쓰며 다니는지 (저가형·균형형·고급형). 있으면 등급은 이 값을 따른다. */
  style?: SpendStyle;
  /** 왜 이 순서로 짰는지 (조사한 도시만). */
  why?: string[];
  /** 여행 시기와 철이 안 맞아 코스에서 뺀 이름난 곳과 대신 갈 만한 곳. */
  offSeason?: OffSeasonPick[];
}

export interface OffSeasonPick {
  name: string;
  emoji: string;
  /** 왜 지금은 아닌지 (예: '장미 시기는 5~6월이에요'). */
  text: string;
  /** 대신 갈 만한 곳. inCourse면 이 코스에 이미 들어 있다. */
  instead: Array<{ placeId: string; name: string; emoji: string; inCourse: boolean }>;
}

/** 쓰는 수준 (Son 2026-12-17: 등급마다 비용이 비슷해 의미가 없었다 → 식사·이동을 실제로 다르게). */
export type SpendStyle = 'budget' | 'balanced' | 'premium';
const STYLE_INFO: Record<SpendStyle, { name: string; meal: number; summary: string }> = {
  budget: { name: '가성비', meal: 0.55, summary: '식사는 현지 분식·시장 위주, 이동은 대중교통·도보로 아껴요.' },
  balanced: { name: '기본', meal: 1, summary: '평점 좋은 식당과 대중교통으로 무난하게 다녀요.' },
  premium: { name: '프리미엄', meal: 2.4, summary: '식사는 고급 레스토랑, 이동은 택시로 편하게 다녀요.' },
};

/**
 * 같은 코스를 쓰는 수준에 맞게 바꾼다: 식사 값(가성비 ×0.55, 프리미엄 ×2.4), 프리미엄은 대중교통 구간을 택시로.
 * 동선·시간표는 그대로라 영업시간 검사도 그대로 맞다.
 */
export function styleCourse(c: Course, style: SpendStyle, info: Pick<CityInfo, 'transitFare'>, travelers: number): Course {
  const st = STYLE_INFO[style];
  const taxi = (t: Travel): Travel => (style === 'premium' && t.mode === '대중교통' ? { ...t, mode: '택시', cost: round100((3000 + t.km * 1200) / Math.min(4, Math.max(1, travelers))) } : t);
  const days = c.days.map((d) => {
    const stops = d.stops.map((x) => ({
      ...x,
      ...(x.meal ? { cost: round1000(x.cost * st.meal) } : {}),
      ...(x.meal && style === 'premium' && x.placeId?.startsWith('generic-') ? { name: x.meal === 'lunch' ? '근처 고급 레스토랑에서 점심' : '근처 고급 레스토랑에서 저녁' } : {}),
      ...(x.travel ? { travel: taxi(x.travel) } : {}),
    }));
    const back = d.backToHotel ? taxi(d.backToHotel) : undefined;
    return { ...d, stops, ...(back ? { backToHotel: back } : {}), cost: stops.reduce((a, x) => a + x.cost + (x.travel?.cost ?? 0), 0) + (back?.cost ?? 0) };
  });
  const perPersonCost = days.reduce((a, d) => a + d.cost, 0);
  void info;
  return {
    ...c,
    id: `${c.id}-${style}`,
    style,
    title: `${c.title} · ${st.name}`,
    summary: `${c.summary} ${st.summary}`,
    days,
    perPersonCost,
    totalCost: perPersonCost * travelers,
    restaurants: c.restaurants.map((r) => ({ ...r, cost: round1000(r.cost * st.meal) })),
  };
}

export interface PlanBudget {
  budget: number;
  flight: number;
  hotel: number;
  /** 현지 경비 (코스). */
  activities: number;
  total: number;
  remaining: number;
  fits: boolean;
}

/** 두 좌표 사이 직선 거리 (km). */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 이동 방법·시간·비용 추정. 실제 길 거리는 직선의 약 1.3배로 본다. */
export function estimateTravel(a: { lat: number; lng: number }, b: { lat: number; lng: number }, info: Pick<CityInfo, 'transitFare'>, travelers = 1): Travel {
  const km = Math.round(haversineKm(a, b) * 1.3 * 10) / 10;
  if (km <= 1.2) return { mode: '도보', minutes: Math.max(3, Math.round((km / 4.5) * 60)), km, cost: 0 };
  if (km <= 20) return { mode: '대중교통', minutes: Math.round(10 + (km / 22) * 60), km, cost: info.transitFare };
  const fare = 3000 + km * 1200;
  return { mode: '택시', minutes: Math.round(10 + (km / 40) * 60), km, cost: round100(fare / Math.min(4, Math.max(1, travelers))) };
}

type Pt = { lat: number; lng: number };

/** 호텔에서 출발해 돌아오는 순서: 최근접 이웃으로 시작해 2-opt로 거리를 줄인다. */
export function optimizeRoute<T extends Pt>(start: Pt, points: T[]): T[] {
  if (points.length <= 1) return [...points];
  const left = [...points];
  const route: T[] = [];
  let cur: Pt = start;
  while (left.length) {
    let bi = 0;
    for (let i = 1; i < left.length; i++) if (haversineKm(cur, left[i]) < haversineKm(cur, left[bi])) bi = i;
    cur = left[bi];
    route.push(left.splice(bi, 1)[0]);
  }
  const len = (r: T[]) => routeLength(start, r);
  let improved = true;
  let best = len(route);
  let guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 0; i < route.length - 1; i++)
      for (let k = i + 1; k < route.length; k++) {
        const cand = [...route.slice(0, i), ...route.slice(i, k + 1).reverse(), ...route.slice(k + 1)];
        const l = len(cand);
        if (l + 1e-9 < best) {
          route.splice(0, route.length, ...cand);
          best = l;
          improved = true;
        }
      }
  }
  return route;
}

/** 호텔 → 장소들 → 호텔 직선 거리 합 (km). */
export function routeLength(start: Pt, route: Pt[]): number {
  let d = 0;
  let cur = start;
  for (const p of route) {
    d += haversineKm(cur, p);
    cur = p;
  }
  return d + haversineKm(cur, start);
}

const THEMES: Record<CourseTheme, { title: string; emoji: string; summary: string; maxStops: number; dayStart: number; dayEnd: number; snack: boolean }> = {
  classic: { title: '대표 명소 정복', emoji: '📸', summary: '꼭 봐야 할 명소 위주로 알차게 돌아요.', maxStops: 4, dayStart: 9 * 60 + 30, dayEnd: 21 * 60 + 30, snack: false },
  food: { title: '맛집·시장 탐방', emoji: '🍜', summary: '시장·야시장과 평점 높은 맛집을 중심으로 먹으며 다녀요.', maxStops: 3, dayStart: 10 * 60, dayEnd: 22 * 60, snack: true },
  relaxed: { title: '여유롭게 가성비', emoji: '🌿', summary: '하루 2~3곳만, 공원·카페와 무료 명소로 느긋하게 다녀요.', maxStops: 2, dayStart: 10 * 60 + 30, dayEnd: 20 * 60 + 30, snack: false },
};

function themeScore(theme: CourseTheme, p: Place): number {
  const pop = p.popularity;
  if (theme === 'classic') return pop * 2 + (p.kind === 'sight' ? 1 : 0) - p.cost / 60000;
  if (theme === 'food') return pop + (p.kind === 'market' || p.kind === 'night' ? 4 : 0) + (p.kind === 'shopping' ? 1 : 0) - p.cost / 80000;
  return pop + (p.kind === 'nature' || p.kind === 'cafe' ? 3 : 0) + (p.cost === 0 ? 2 : -p.cost / 15000);
}

function mealScore(theme: CourseTheme, p: Place, from: Pt): number {
  const dist = haversineKm(from, p);
  const rating = p.rating ?? 4;
  if (theme === 'food') return rating * 3 + p.popularity - dist * 0.6;
  if (theme === 'relaxed') return rating * 2 - p.cost / 8000 - dist * 1.2;
  return rating * 2 + p.popularity * 0.5 - dist * 1.2;
}

const isMealPlace = (p: Place) => p.kind === 'food';
/** 테마 코스에 넣을 장소. 하루를 다 쓰는 곳(테마파크 등)은 대표 명소 코스에만 넣는다. */
const isActivity = (theme: CourseTheme, p: Place) => p.kind !== 'food' && (p.kind !== 'cafe' || theme === 'relaxed') && (theme === 'classic' || p.durationMin <= 240);

/** 하루에 쓸 수 있는 시간 [시작, 끝] (분). 도착일·귀국일은 항공편에 맞춘다. */
export function dayWindows(req: PlanRequest, flight: FlightOffer, info: CityInfo, theme: CourseTheme = 'classic'): Array<{ day: number; date: string; start: number; end: number; note?: string }> {
  const { days } = validatePlanRequest(req);
  const t = THEMES[theme];
  const arriveDate = flight.outbound.arriveAt.slice(0, 10);
  const leaveDate = flight.inbound.departAt.slice(0, 10);
  const out: Array<{ day: number; date: string; start: number; end: number; note?: string }> = [];
  for (let d = 0; d < days; d++) {
    const date = addDaysIso(req.startDate, d);
    let start = t.dayStart;
    let end = t.dayEnd;
    let note: string | undefined;
    if (date < arriveDate) {
      out.push({ day: d, date, start: 0, end: 0, note: '이동하는 날 (기내)' });
      continue;
    }
    if (flight.skipped && date === arriveDate) {
      start = Math.max(start, minutesOf(flight.outbound.arriveAt) + 40);
      note = `교통편을 아직 안 정해서 낮 ${flight.outbound.arriveAt.slice(11)}쯤 도착하는 걸로 짰어요`;
    } else if (flight.mode && date === arriveDate) {
      // 국내 이동: 역·터미널 → 숙소 20분 + 짐 맡기기 20분. 이동 필요 없음이면 그대로
      if (flight.mode !== 'none') {
        start = Math.max(start, minutesOf(flight.outbound.arriveAt) + 40);
        note = `${flight.outbound.arriveAt.slice(11)} ${flight.airline}로 ${req.city} 도착`;
      }
    } else if (date === arriveDate) {
      // 입국 심사·짐 찾기 40분(국내선은 짐 찾기 20분) + 공항 → 호텔 + 체크인·짐 맡기기 30분
      start = Math.max(start, minutesOf(flight.outbound.arriveAt) + (req.country === 'KR' ? 20 : 40) + info.airportTransferMin + 30);
      note = `${flight.outbound.arriveAt.slice(11)} ${info.airportName} 도착 → ${info.airportTransfer}`;
    }
    if (flight.skipped && date === leaveDate) {
      end = Math.min(end, minutesOf(flight.inbound.departAt) - 40);
      note = `${note ? `${note} / ` : ''}저녁 ${flight.inbound.departAt.slice(11)}쯤 돌아가는 걸로 짰어요`;
    } else if (flight.mode && date === leaveDate) {
      if (flight.mode !== 'none') {
        end = Math.min(end, minutesOf(flight.inbound.departAt) - 40);
        note = `${note ? `${note} / ` : ''}${flight.inbound.departAt.slice(11)} ${flight.airline}로 돌아가기`;
      }
    } else if (date === leaveDate) {
      // 출발 2시간 전(국내선은 1시간 전) 공항 도착
      const home = req.country === 'KR';
      end = Math.min(end, minutesOf(flight.inbound.departAt) - (home ? 60 : 120) - info.airportTransferMin);
      note = `${note ? `${note} / ` : ''}${flight.inbound.departAt.slice(11)} ${home ? '돌아오는 편 · 1시간' : '귀국편 · 2시간'} 전 공항 도착`;
    } else if (date > leaveDate) {
      out.push({ day: d, date, start: 0, end: 0, note: '귀국' });
      continue;
    }
    out.push({ day: d, date, start, end: Math.max(start, end), note });
  }
  return out;
}

interface Sched {
  stops: CourseStop[];
  back?: Travel;
  end: number;
  usedMeals: string[];
}

function toStop(p: Place, start: number, travel: Travel | undefined, meal?: CourseStop['meal']): CourseStop {
  return {
    placeId: p.id,
    name: p.name,
    kind: p.kind,
    emoji: p.emoji,
    area: p.area,
    start: hhmm(start),
    end: hhmm(start + p.durationMin),
    cost: p.cost,
    ...(meal ? { meal } : {}),
    ...(p.note ? { note: p.note } : {}),
    ...(p.tip ? { tip: p.tip } : {}),
    ...(p.hours ? { hours: p.hours } : p.hoursGuess ? { hours: HOURS_UNKNOWN } : {}),
    ...(p.rating != null ? { rating: p.rating } : {}),
    ...(travel ? { travel } : {}),
    lat: p.lat,
    lng: p.lng,
    ...(p.address ? { address: p.address } : {}),
    ...(p.approximateAddress ? { approximateAddress: true } : {}),
    ...(p.phone ? { phone: p.phone } : {}),
    ...(p.email ? { email: p.email } : {}),
    ...(p.website ? { website: p.website } : {}),
    ...(p.photoUrl ? { photoUrl: p.photoUrl } : {}),
    ...(p.menu ? { menu: p.menu } : {}),
    ...(p.costUnknown ? { costUnknown: true } : {}),
    ...(p.source ? { source: p.source } : {}),
  };
}

/** 영업시간 [여는 시각, 닫는 시각] (분). '종일'·없음이면 null. 닫는 시각이 여는 시각보다 이르면 다음 날 새벽까지. */
function openHours(hours?: string): [number, number] | null {
  const m = hours ? /(\d{1,2}):(\d{2})\s*[~\-–]\s*(\d{1,2}):(\d{2})/.exec(hours) : null;
  if (!m) return null;
  const open = Number(m[1]) * 60 + Number(m[2]);
  let close = Number(m[3]) * 60 + Number(m[4]);
  if (close <= open) close += 24 * 60;
  return [open, close];
}
/** 그 시각에 도착해서 다 보고 나올 때까지 문을 여는지 (앱이 짜는 코스에는 이용 불가가 없게, Son 2026-12-17). */
export function fitsHours(hours: string | undefined, arrive: number, stay: number): boolean {
  const h = openHours(hours);
  if (!h) return true;
  return arrive >= h[0] && arrive + stay <= h[1];
}

/** 운영 시간을 확인하지 못한 곳에 보여 주는 말. */
export const HOURS_UNKNOWN = '운영 시간 확인 필요';

/** 배치할 때 쓰는 시간대. 추정 시간대보다 오래 머무는 곳(놀이공원)은 닫는 시각을 늦춰 본다. */
function placeWindow(p: Place): [number, number] | null {
  if (p.hours) return openHours(p.hours);
  const g = openHours(p.hoursGuess);
  return g && [g[0], Math.max(g[1], g[0] + p.durationMin + 60)];
}

/** 영업시간에 더해 매표·주문 마감과 식당 쉬는 시간까지 본다. */
function fitsPlace(p: Place, arrive: number): boolean {
  const h = placeWindow(p);
  if (h && (arrive < h[0] || arrive + p.durationMin > h[1])) return false;
  if (p.lastEntry && !(p.lastEntry < '05:00') && arrive > clockMin(p.lastEntry)) return false;
  const b = openHours(p.breakTime);
  return !b || arrive + p.durationMin <= b[0] || arrive >= b[1];
}

/** 식당을 찾는 반경 (직선, km). 이 안에 아는 맛집이 없으면 '근처 식당'으로 둔다. */
const MEAL_RADIUS_KM = 5;

/** 정해진 순서대로 시간을 매기고 점심·저녁(·간식)을 가까운 맛집으로 끼워 넣는다. */
function schedule(theme: CourseTheme, hotel: Pt, route: Place[], win: { start: number; end: number }, meals: Place[], usedMeals: Set<string>, info: CityInfo, travelers: number): Sched {
  const stops: CourseStop[] = [];
  const used: string[] = [];
  const routeIds = new Set(route.map((p) => p.id));
  let t = win.start;
  let cur: Pt = hotel;
  // 점심은 13시 전에 시작해 13시 30분 넘어까지 있는 날, 저녁은 19시 30분까지 있는 날만
  let lunch = win.start > 13 * 60 || win.end < 14 * 60;
  let dinner = win.end < 19 * 60 + 30;
  let snack = !THEMES[theme].snack || win.start > 15 * 60 || win.end < 16 * 60;

  const pickMeal = (from: Pt, pred: (p: Place) => boolean, next?: Pt): Place | undefined => {
    let best: Place | undefined;
    let bestS = -Infinity;
    for (const m of meals) {
      if (usedMeals.has(m.id) || used.includes(m.id) || routeIds.has(m.id) || !pred(m)) continue;
      // 밥 먹으러 다른 동네까지 가지 않는다 (제주처럼 넓은 곳)
      if (haversineKm(from, m) > MEAL_RADIUS_KM) continue;
      if (!fitsPlace(m, t + estimateTravel(from, m, info, travelers).minutes)) continue;
      // 다음 장소 쪽으로 가는 길에 있는 맛집이 좋다
      const sc = mealScore(theme, m, from) - (next ? haversineKm(m, next) * 0.8 : 0);
      if (sc > bestS) {
        bestS = sc;
        best = m;
      }
    }
    return best;
  };
  const visit = (p: Place, meal?: CourseStop['meal']) => {
    const tr = estimateTravel(cur, p, info, travelers);
    t += tr.minutes;
    stops.push(toStop(p, t, tr, meal));
    t += p.durationMin;
    cur = p;
    if (meal) used.push(p.id);
  };
  const mealPlace = (kind: 'lunch' | 'dinner' | 'snack', next?: Pt): Place | undefined => {
    const pred = kind === 'snack' ? (p: Place) => p.kind === 'cafe' : isMealPlace;
    return pickMeal(cur, pred, next) ?? (kind === 'snack' ? undefined : genericMeal(cur, kind, info));
  };
  const maybeMeals = (next?: Pt) => {
    // 긴 일정(테마파크 등) 때문에 식사 시간을 한참 넘기면 그 끼니는 현장에서 해결한다고 보고 넘어간다
    if (!lunch && t > 14 * 60 + 30) lunch = true;
    if (!snack && t > 17 * 60 + 30) snack = true;
    if (!dinner && t > 21 * 60) dinner = true;
    if (!lunch && t >= 11 * 60 + 30) {
      const m = mealPlace('lunch', next);
      if (m) visit(m, 'lunch');
      lunch = true;
    }
    if (!snack && t >= 15 * 60) {
      const m = mealPlace('snack', next);
      if (m) visit(m, 'snack');
      snack = true;
    }
    if (!dinner && t >= 17 * 60 + 30) {
      const m = mealPlace('dinner', next);
      if (m) visit(m, 'dinner');
      dinner = true;
    }
  };

  // 문 여는 시간에만 넣는다: 너무 이르면 90분까지는 기다리고, 그보다 이르면 뒤로 미뤄 다시 보고, 닫은 뒤면 뺀다
  const queue = [...route];
  const deferred = new Set<string>();
  while (queue.length) {
    const p = queue.shift()!;
    maybeMeals(p);
    const arrive = t + estimateTravel(cur, p, info, travelers).minutes;
    const h = placeWindow(p);
    if (!fitsPlace(p, arrive)) {
      if (h && arrive < h[0] && h[0] - arrive <= 90 && h[0] + p.durationMin <= h[1]) {
        t += h[0] - arrive;
      } else if (h && arrive < h[0] && !deferred.has(p.id)) {
        deferred.add(p.id);
        queue.push(p);
        continue;
      } else continue;
    }
    visit(p);
  }
  maybeMeals();
  if (!lunch && t < 14 * 60 && win.end - t >= 60) {
    t = Math.max(t, 12 * 60 - 15);
    const m = mealPlace('lunch');
    if (m) visit(m, 'lunch');
  }
  if (!dinner && t <= 21 * 60 && win.end - Math.max(t, 18 * 60) >= 60) {
    t = Math.max(t, 18 * 60);
    const m = mealPlace('dinner');
    if (m) visit(m, 'dinner');
  }
  const back = stops.length ? estimateTravel(cur, hotel, info, travelers) : undefined;
  return { stops, back, end: t + (back?.minutes ?? 0), usedMeals: used };
}

/** 맛집 데이터가 없을 때: 지금 있는 곳 근처 식당 (가격만 예상). */
function genericMeal(at: Pt, kind: 'lunch' | 'dinner', info: CityInfo): Place {
  const cost = round1000(info.transitFare * (kind === 'lunch' ? 6 : 9));
  return { id: `generic-${kind}-${at.lat.toFixed(4)}-${at.lng.toFixed(4)}`, name: kind === 'lunch' ? '근처 식당에서 점심' : '근처 식당에서 저녁', kind: 'food', area: '', lat: at.lat, lng: at.lng, durationMin: kind === 'lunch' ? 50 : 70, cost, popularity: 1, emoji: '🍽️' };
}

function dayTitle(stops: CourseStop[]): string {
  const areas: string[] = [];
  for (const s of stops) if (s.area && !s.meal && !areas.includes(s.area)) areas.push(s.area);
  return areas.slice(0, 3).join('·') || '자유 시간';
}

/**
 * 테마별 코스를 만든다. 날마다 아직 안 간 곳 중 점수가 가장 높은 곳을 먼저 고르고,
 * 시간이 허락하는 만큼 그 근처 장소를 붙인 다음 호텔 기준으로 이동 순서를 최적화한다.
 */
export function buildCourse(theme: CourseTheme, req: PlanRequest, flight: FlightOffer, hotel: Pick<HotelOffer, 'lat' | 'lng' | 'name'>, places: Place[], info: CityInfo): Course {
  const cfg = THEMES[theme];
  const windows = dayWindows(req, flight, info, theme);
  const region = regionFor(req.country, req.city);
  const all = places.filter((p) => isActivity(theme, p));
  /** 문을 닫아 뺀 곳 (왜 이렇게 짰는지 알려 준다). */
  const closedSkipped = new Set<string>();
  // 코스 장소로 쓰는 곳(여유 코스의 카페 등)은 식사·간식 후보에서 뺀다
  const allMeals = places.filter((p) => (isMealPlace(p) || p.kind === 'cafe') && !isActivity(theme, p));
  const usedPlaces = new Set<string>();
  const usedMeals = new Set<string>();
  const hotelPt = { lat: hotel.lat, lng: hotel.lng };
  const days: CourseDay[] = [];
  // 바나힐·유니버설처럼 반나절 넘게 걸리는 대표 명소: 사흘에 한 곳, 온종일 있는 날에 먼저 넣는다
  const isBig = (p: Place) => p.popularity >= 4 && p.durationMin >= 240;
  let bigLeft = theme === 'classic' ? Math.ceil(windows.length / 3) : 0;

  for (const [wi, w] of windows.entries()) {
    const avail = w.end - w.start;
    if (avail < 60) {
      days.push({ day: w.day, date: w.date, title: w.note?.startsWith('이동') || w.note === '귀국' ? '이동' : '도착·휴식', note: w.note, stops: [], distanceKm: 0, cost: 0 });
      continue;
    }
    // 그날 쉬는 곳은 빼고, 계절·날씨·그날 축제를 점수에 더한다
    const scoreOf = (p: Place) => themeScore(theme, p) + seasonScore(p, w.date, region);
    const activities = all.filter((p) => !isClosedOn(p, w.date) && !offSeason(p, w.date)?.skip).sort((a, b) => scoreOf(b) - scoreOf(a));
    if (all.length !== activities.length) for (const p of all) if (p.popularity >= 4 && isClosedOn(p, w.date)) closedSkipped.add(p.name);
    const meals = allMeals.filter((p) => !isClosedOn(p, w.date));
    // 시간이 짧은 날은 장소 수를 줄인다 (식사 시간을 대략 빼고 본다)
    const maxStops = Math.max(1, Math.min(cfg.maxStops, Math.floor((avail - 90) / 110) + 1));
    // 갈 곳이 많지 않은 도시는 앞쪽 날에 몰아넣지 않고 남은 날에 나눈다
    const left = activities.filter((p) => !usedPlaces.has(p.id) && !(p.months?.length && !p.months.includes(Number(w.date.slice(5, 7))))).length;
    const daysLeft = windows.slice(wi).filter((x) => x.end - x.start >= 60).length;
    const cap = Math.min(maxStops, Math.max(1, Math.ceil(left / daysLeft)));
    const fits = (list: Place[]) => {
      const route = optimizeRoute(hotelPt, list.sort((a, b) => Number(a.kind === 'night') - Number(b.kind === 'night')));
      const ordered = [...route.filter((p) => p.kind !== 'night'), ...route.filter((p) => p.kind === 'night')];
      const sch = schedule(theme, hotelPt, ordered, w, meals, usedMeals, info, req.travelers);
      // 문 여는 시간에 안 맞아 빠진 곳이 있으면 안 된다 (다녀온 곳으로 치면 다른 날에도 못 넣는다)
      const placed = new Set(sch.stops.map((x) => x.placeId));
      return { ok: sch.end <= w.end + 15 && list.every((p) => placed.has(p.id)), sch };
    };
    const chosen: Place[] = [];
    let result: Sched | undefined;
    // 그날의 중심이 될 곳: 점수가 높은 곳부터. 도착일·귀국일처럼 짧은 날은 숙소에서 가까운 쪽을 더 쳐 준다
    const reach = avail < 8 * 60 ? 0.12 : 0.03;
    // '대표 명소' 코스는 그 도시에서 가장 이름난 곳이 멀어도 하루를 내준다
    const seedScore = (p: Place) => scoreOf(p) + (theme === 'classic' && p.popularity >= 5 && avail >= 8 * 60 ? 3 : 0) + (bigLeft > 0 && isBig(p) && avail >= 9 * 60 ? 4 : 0) - haversineKm(hotelPt, p) * reach;
    const seed = [...activities].sort((a, b) => seedScore(b) - seedScore(a)).find((p) => !usedPlaces.has(p.id) && fits([p]).ok);
    if (seed) {
      if (isBig(seed)) bigLeft--;
      chosen.push(seed);
      result = fits([...chosen]).sch;
      // 가까운 곳부터 붙여 본다 (점수가 높을수록 조금 멀어도 괜찮다)
      const near = activities
        .filter((p) => !usedPlaces.has(p.id) && p !== seed)
        .map((p) => ({ p, s: scoreOf(p) - Math.min(...chosen.map((c) => haversineKm(c, p))) * 0.8 }))
        .sort((a, b) => b.s - a.s)
        .map((x) => x.p);
      for (const p of near) {
        if (chosen.length >= cap) break;
        const tryIt = fits([...chosen, p]);
        if (tryIt.ok) {
          chosen.push(p);
          result = tryIt.sch;
        }
      }
    } else {
      result = schedule(theme, hotelPt, [], w, meals, usedMeals, info, req.travelers);
    }
    chosen.forEach((p) => {
      usedPlaces.add(p.id);
      usedMeals.add(p.id);
    });
    const sch = result as Sched;
    // 그날 그곳에서 축제가 열리면 알려 준다
    for (const f of festivalsOn(region, w.date)) {
      const at = festivalPlace(f, places);
      const st = at && sch.stops.find((x) => x.placeId === at.id);
      if (st) st.note = [`🎉 ${f.name}`, st.note].filter(Boolean).join(' · ');
    }
    for (const st of sch.stops) markOffSeason(st, places, w.date);
    sch.usedMeals.forEach((id) => usedMeals.add(id));
    const legs = [...sch.stops.map((s) => s.travel).filter((x): x is Travel => !!x), ...(sch.back ? [sch.back] : [])];
    days.push({
      day: w.day,
      date: w.date,
      title: dayTitle(sch.stops),
      ...(w.note ? { note: w.note } : {}),
      stops: sch.stops,
      ...(sch.back ? { backToHotel: sch.back } : {}),
      distanceKm: Math.round(legs.reduce((a, l) => a + l.km, 0) * 10) / 10,
      cost: sch.stops.reduce((a, s) => a + s.cost + (s.travel?.cost ?? 0), 0) + (sch.back?.cost ?? 0),
    });
  }

  const skipped = offSeasonPicks(days, places);
  const perPersonCost = days.reduce((a, d) => a + d.cost, 0);
  const allStops = days.flatMap((d) => d.stops);
  const restaurants: CourseStop[] = [];
  for (const s of allStops) if (s.meal && s.placeId && !s.placeId.startsWith('generic-') && !restaurants.some((r) => r.placeId === s.placeId)) restaurants.push(s);
  const highlights = allStops
    .filter((s) => !s.meal)
    .map((s) => places.find((p) => p.id === s.placeId))
    .filter((p): p is Place => !!p)
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, 4)
    .map((p) => p.name);
  return {
    id: `course-${theme}`,
    theme,
    title: cfg.title,
    emoji: cfg.emoji,
    summary: cfg.summary,
    days,
    perPersonCost,
    totalCost: perPersonCost * req.travelers,
    totalDistanceKm: Math.round(days.reduce((a, d) => a + d.distanceKm, 0) * 10) / 10,
    highlights,
    restaurants,
    tips: cityTips(req.city, info, allStops, hotel, flight, region, req),
    ...(region ? { why: courseReasons(region, days, places, closedSkipped, hotel.name) } : {}),
    ...(skipped.length ? { offSeason: skipped } : {}),
  };
}

/** 갈 수는 있지만 제철이 아닌 곳이면 알려 줄 말을 붙인다. */
function markOffSeason(st: CourseStop, places: Place[], iso: string): void {
  const p = places.find((x) => x.id === st.placeId);
  const off = p && offSeason(p, iso);
  if (off) st.offSeason = off.text;
  else delete st.offSeason;
}

/** 이미 짜 둔 일정의 한 칸이 철과 안 맞으면 이유와 대신 갈 만한 곳 이름. used: 일정에 이미 있는 제목들. */
export function offSeasonFor(country: string, city: string, title: string, iso: string, used: string[] = []): { text: string; instead: string[] } | undefined {
  const region = regionFor(country, city);
  const name = placeNameOf(title);
  const p = region?.places.find((x) => x.name === name);
  const off = p && offSeason(p, iso);
  if (!off) return undefined;
  const have = new Set(used.map(placeNameOf));
  return { text: off.text, instead: off.skip ? seasonAlternatives(p, iso, region!.places.filter((q) => !have.has(q.name))).map((q) => q.name) : [] };
}

/** 여행 내내 철이 안 맞아 뺀 곳. 이름난 곳부터 네 곳까지, 대안은 서로 겹치지 않게. */
function offSeasonPicks(days: CourseDay[], places: Place[]): OffSeasonPick[] {
  const dates = days.map((d) => d.date);
  if (!dates.length) return [];
  const inCourse = new Set(days.flatMap((d) => d.stops.map((x) => x.placeId)));
  const date = days.find((d) => d.stops.length)?.date ?? dates[0];
  const taken = new Set<string>();
  return places
    .filter((p) => dates.every((iso) => offSeason(p, iso)?.skip))
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, 4)
    .map((p) => {
      const instead = seasonAlternatives(p, date, places.filter((q) => !taken.has(q.id)));
      instead.forEach((q) => taken.add(q.id));
      return { name: p.name, emoji: p.emoji, text: offSeason(p, date)!.text, instead: instead.map((q) => ({ placeId: q.id, name: q.name, emoji: q.emoji, inCourse: inCourse.has(q.id) })) };
    });
}

/** 왜 이 순서인지: 동선, 제철, 실내, 휴무, 축제. 실제 자료가 있는 것만 말한다. */
function courseReasons(region: RegionData, days: CourseDay[], places: Place[], closed: Set<string>, hotelName: string): string[] {
  const out = [`${hotelName}에서 출발해 하루에 가까운 곳끼리 묶고, 이동이 짧은 순서로 놓았어요.`];
  const byId = new Map(places.map((p) => [p.id, p]));
  const visited = days.flatMap((d) => d.stops.filter((x) => !x.meal).map((x) => ({ p: byId.get(x.placeId ?? ''), date: d.date })));
  const month = (iso: string) => Number(iso.slice(5, 7));
  const list = (n: string[]) => `${[...new Set(n)].slice(0, 3).join(', ')}${new Set(n).size > 3 ? ' 등' : ''}`;
  const now = visited.filter((v) => v.p?.months?.includes(month(v.date)) || (v.p?.seasonal && v.p.seasonal.off !== 'closed' && v.p.seasonal.months.includes(month(v.date)))).map((v) => v.p!.name);
  if (now.length) out.push(`${month(visited[0].date)}월에 가기 좋은 곳을 먼저 넣었어요: ${list(now)}`);
  const indoor = visited.filter((v) => v.p?.indoor).map((v) => v.p!.name);
  const c = region.climate?.[month(days[0].date) - 1];
  if (indoor.length && c?.avg != null) out.push(`${month(days[0].date)}월 평균 기온이 ${c.avg}도${c.rainDays && c.rainDays >= 5 ? `이고 비 오는 날이 ${Math.round(c.rainDays)}일쯤이라` : '라서'} 실내도 섞었어요: ${list(indoor)}`);
  const fest = [...new Set(days.flatMap((d) => festivalsOn(region, d.date).filter((f) => { const at = festivalPlace(f, places); return at && d.stops.some((x) => x.placeId === at.id); }).map((f) => `${f.name}(${at0(f.start!)}~${at0(f.end ?? f.start!)})`)))];
  if (fest.length) out.push(`여행 기간에 열리는 축제를 넣었어요: ${fest.join(', ')}`);
  const missed = [...closed].filter((n) => !visited.some((v) => v.p?.name === n));
  const quiet = days.slice(1).filter((d) => d.stops.length && !d.stops.some((x) => !x.meal)).length;
  if (quiet) out.push(`조사한 곳을 거의 다 넣어서 ${quiet}일은 비워 두었어요. 쉬거나 가까운 다른 도시를 더해 보세요.`);
  if (missed.length) out.push(`가는 날 쉬는 곳은 뺐어요: ${list(missed)}`);
  return out;
}
const at0 = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 그 달 평균 기온으로 날씨·옷차림 한 줄. */
function climateText(region: RegionData | undefined, startDate: string): string | undefined {
  const m = Number(startDate.slice(5, 7));
  const c = region?.climate?.[m - 1];
  if (c?.avg == null) return undefined;
  const wear = c.avg < 5 ? '두꺼운 외투와 목도리를 챙기세요.' : c.avg < 12 ? '외투와 겹쳐 입을 옷을 챙기세요.' : c.avg < 20 ? '얇은 겉옷이면 돼요.' : c.avg < 26 ? '가벼운 옷에 얇은 겉옷 하나면 돼요.' : '시원한 옷과 모자, 물을 챙기세요.';
  return `${m}월은 보통 ${c.low != null && c.high != null ? `${c.low}~${c.high}도` : `평균 ${c.avg}도`}예요.${c.rainDays ? ` 비 오는 날이 한 달에 ${Math.round(c.rainDays)}일쯤이에요.` : ''} ${wear}`;
}

function cityTips(city: string, info: CityInfo, stops: CourseStop[], hotel: Pick<HotelOffer, 'lat' | 'lng' | 'name'>, flight: Pick<FlightOffer, 'mode' | 'skipped'>, region: RegionData | undefined, req: Pick<PlanRequest, 'country' | 'startDate'>): CourseTip[] {
  const ground = flight.mode;
  const home = req.country === 'KR';
  const plugOk = /220V|230V/.test(info.plug) && !/어댑터/.test(info.plug);
  const tips: CourseTip[] = [
    { icon: '🚇', title: '교통·패스', text: info.transitTip, detail: [`대중교통 1회 평균 약 ${info.transitFare.toLocaleString('ko-KR')}원으로 계산했어요.`, '코스의 장소를 누르면 앞 장소에서 가는 길을 지도 앱으로 열 수 있어요.'], links: [{ label: `${city} 교통 패스 찾아보기`, url: searchUrl(`${city} 교통 패스`) }] },
    ground
      ? { icon: '🧳', title: '도착 → 숙소', text: flight.skipped ? '교통편을 정하면 일정 탭에서 넣어 주세요. 도착 시각에 맞춰 첫날 일정을 옮기면 돼요.' : ground === 'none' ? '이동 없이 바로 일정을 시작해요.' : `${DOMESTIC_MODE_LABEL[ground]}로 ${city}에 도착해 숙소로 가요.`, detail: ['도착하면 짐 맡기기까지 40분쯤 잡고 일정을 시작해요.'], links: [{ label: `${city}에서 숙소까지 길찾기`, url: directionsUrl(city, hotel, '대중교통') }] }
      : { icon: '✈️', title: '공항 → 호텔', text: info.airportTransfer, detail: [`${info.airportName}에서 ${hotel.name}까지 약 ${info.airportTransferMin}분으로 잡았어요.`, `도착 날은 ${home ? '짐 찾기 20분' : '입국 심사·짐 찾기 40분'}과 체크인 30분을 더해 일정을 시작해요.`], links: [{ label: '공항에서 호텔까지 길찾기', url: directionsUrl(info.airportName, hotel, '대중교통') }] },
    { icon: '🌤️', title: '날씨·옷차림', text: climateText(region, req.startDate) ?? info.weather, links: [{ label: `${city} 날씨 예보 보기`, url: searchUrl(`${city} 날씨`) }] },
    { icon: '🔌', title: '전압·플러그', text: info.plug, detail: [plugOk ? '한국 충전기를 그대로 쓸 수 있어요.' : '휴대폰·노트북 충전기는 대부분 100~240V를 지원해 어댑터만 있으면 돼요. 드라이기·고데기는 전압을 꼭 확인하세요.'] },
    { icon: '💁', title: '팁 문화', text: info.tipping },
    { icon: '🚨', title: '긴급 연락', text: info.emergency, ...(home ? {} : { detail: ['여권 분실·사고 등은 외교부 영사콜센터(24시간)로 연락하세요: +82-2-3210-0404'], links: [{ label: '영사콜센터 전화', url: 'tel:+82232100404' }] }) },
  ];
  if (info.phrases.length) tips.push({ icon: '🗣️', title: '쓸 만한 현지 말', text: info.phrases[0], detail: info.phrases });
  const taxi = stops.filter((s) => s.travel?.mode === '택시');
  if (taxi.length) tips.push({ icon: '🚕', title: '멀리 가는 곳', text: `${taxi.map((s) => s.name).join(', ')}은(는) 멀어서 택시·투어 차량이 편해요.` });
  return tips;
}

/** 테마별 코스 여러 개 (같은 장소만 반복되는 코스는 뺀다). */
export function buildCourses(req: PlanRequest, flight: FlightOffer, hotel: Pick<HotelOffer, 'lat' | 'lng' | 'name'>, places: Place[], info: CityInfo, themes: CourseTheme[] = ['classic', 'food', 'relaxed']): Course[] {
  const base: Course[] = [];
  for (const th of themes) {
    const c = buildCourse(th, req, flight, hotel, places, info);
    const key = c.days.map((d) => d.stops.map((s) => s.placeId).join(',')).join('|');
    if (base.some((o) => o.days.map((d) => d.stops.map((s) => s.placeId).join(',')).join('|') === key)) continue;
    base.push(c);
  }
  // 코스마다 가성비·기본·프리미엄 세 가지 (같은 동선, 식사·이동 수준만 다르게). 추천순은 기본 → 가성비 → 프리미엄
  const styles: SpendStyle[] = ['balanced', 'budget', 'premium'];
  return styles.flatMap((st) => base.map((c) => styleCourse(c, st, info, req.travelers)));
}

/** Provider로 장소·도시 정보를 받아 코스를 만든다. */
/** plan: 여행 돌아보기로 정한 내 다음 여행 계획 설정 (여행 속도·하루 장소 수·맛집 더 등). 코스 순서에 반영한다. */
export async function suggestCourses(req: PlanRequest, flight: FlightOffer, hotel: HotelOffer, providers: Pick<TravelProviders, 'places'> = mockTravelProviders(), history: TripRecord[] = [], plan: PlanPrefs | null = null): Promise<Course[]> {
  validatePlanRequest(req);
  const [places, info] = await Promise.all([providers.places.searchPlaces(req), providers.places.cityInfo(req)]);
  // 지난 여행에서 유저가 빼 버린 곳은 다시 넣지 않는다 (장소가 너무 적어지면 그대로 둔다)
  const prefs = applyPlanPrefs(learnPreferences(history), plan);
  const avoid = new Set(prefs?.avoid ?? []);
  const kept = places.filter((p) => !avoid.has(p.name));
  return rankCoursesByHistory(buildCourses(req, flight, hotel, kept.length >= 6 ? kept : places, info), prefs);
}

/** 항공 + 숙박 + 코스 현지 경비가 예산 안에 드는지. */
export function planBudget(req: PlanRequest, flight: FlightOffer, hotel: HotelOffer, course?: Course): PlanBudget {
  const activities = course?.totalCost ?? 0;
  const total = flight.totalPrice + hotel.totalPrice + activities;
  return { budget: req.budget, flight: flight.totalPrice, hotel: hotel.totalPrice, activities, total, remaining: req.budget - total, fits: total <= req.budget };
}

// ───────────────────────── 4. 일정으로 바꾸기 ─────────────────────────

export interface PlannedItem {
  day: number;
  title: string;
  category: string;
  /** 1인 예상 비용 (원). 앱 예산은 내 몫 기준이다. */
  estimatedCost: number;
  time?: string;
  place?: string;
  transport?: string;
  essential: boolean;
}

const CATEGORY: Record<string, string> = { food: '식비', cafe: '식비', shopping: '쇼핑' };

/** 고른 항공편·호텔·코스를 여행 일정 항목으로 (1인 비용). */
export function courseItinerary(req: PlanRequest, flight: FlightOffer, hotel: HotelOffer, course: Course): PlannedItem[] {
  const { days } = validatePlanRequest(req);
  const items: PlannedItem[] = [];
  const dayOf = (iso: string) => Math.max(0, Math.min(days - 1, tripDayCount(req.startDate, iso.slice(0, 10)) - 1));
  const perPerson = (n: number) => Math.round(n / req.travelers);
  const ground = flight.mode;
  if (ground !== 'none') items.push({ day: 0, title: `${[flight.airline, flight.outbound.flightNo].filter(Boolean).join(' ')} ${flight.outbound.from}→${flight.outbound.to}`, category: '교통', estimatedCost: flight.pricePerPerson, time: flight.outbound.departAt.slice(11), place: flight.outbound.from, transport: ground ?? '항공', essential: true });
  items.push({ day: dayOf(hotel.checkIn), title: `${hotel.name} 체크인 (${hotel.nights}박)`, category: '숙박', estimatedCost: perPerson(hotel.totalPrice), place: hotel.area, essential: true });
  for (const d of course.days)
    for (const s of d.stops)
      items.push({
        day: d.day,
        title: s.meal ? `${s.meal === 'lunch' ? '점심' : s.meal === 'dinner' ? '저녁' : '간식'} · ${s.name}` : s.name,
        category: s.meal ? '식비' : (CATEGORY[s.kind] ?? '관광'),
        estimatedCost: s.cost + (s.travel?.cost ?? 0),
        time: s.start,
        place: s.area || undefined,
        transport: s.travel ? `${s.travel.mode} ${s.travel.minutes}분` : undefined,
        essential: !!s.meal || s.cost > 0,
      });
  if (ground !== 'none') items.push({ day: dayOf(flight.inbound.departAt), title: `${[flight.airline, flight.inbound.flightNo].filter(Boolean).join(' ')} ${flight.inbound.from}→${flight.inbound.to} ${ground ? '돌아가기' : '귀국'}`, category: '교통', estimatedCost: 0, time: flight.inbound.departAt.slice(11), place: flight.inbound.from, transport: ground ?? '항공', essential: false });
  return items;
}

// ───────────────────────── 5. 코스 고치기 (고르기 전에) ─────────────────────────

/** 'HH:MM' → 분. */
const clockMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export type StopEdit =
  | { type: 'replace'; place: Place }
  | { type: 'custom'; name: string; minutes?: number; cost?: number; area?: string }
  | { type: 'delete' }
  /** 같은 날 안에서 앞(-1)·뒤(1)로 한 칸 옮긴다. 시간은 첫 일정 시작부터 다시 매긴다. */
  | { type: 'move'; dir: -1 | 1 };

/** 이 자리에 대신 넣을 만한 곳: 식사면 다른 맛집, 아니면 다른 명소. 가까운 순. 코스에 이미 있는 곳은 뺀다. */
export function stopAlternatives(course: Course, day: number, index: number, places: Place[], limit = 8): Place[] {
  const d = course.days.find((x) => x.day === day);
  const st = d?.stops[index];
  if (!d || !st) return [];
  const used = new Set(course.days.flatMap((x) => x.stops.map((s) => s.placeId)));
  // 그날 쉬거나 철이 지나 볼 수 없는 곳은 권하지 않는다
  places = places.filter((p) => !isClosedOn(p, d.date) && !offSeason(p, d.date)?.skip);
  const wantMeal = !!st.meal;
  const kindOk = (p: Place, strict: boolean) => (wantMeal ? isMealPlace(p) || p.kind === 'cafe' : !isMealPlace(p) && (!strict || p.kind !== 'cafe' || st.kind === 'cafe'));
  // 명소 자리엔 명소 먼저, 모자라면 카페도
  let pool = places.filter((p) => !used.has(p.id) && kindOk(p, true));
  if (pool.length < 4) pool = places.filter((p) => !used.has(p.id) && kindOk(p, false));
  return pool
    .map((p) => ({ p, s: haversineKm(st, p) - p.popularity * 0.3 - (p.rating ?? 0) * 0.2 + (offSeason(p, d.date) ? 2 : 0) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, limit)
    .map((x) => x.p);
}

/**
 * 코스의 한 곳을 바꾸거나 지운다. 시작 시각은 그대로 두고, 오는 길·다음 곳으로 가는 길·비용·합계를 다시 계산한다.
 * 직접 넣은 곳(custom)은 위치를 모르니 원래 자리 위치를 쓴다.
 */
export function editCourseStop(course: Course, day: number, index: number, edit: StopEdit, ctx: { hotel: { lat: number; lng: number }; info: Pick<CityInfo, 'transitFare'>; travelers: number }): Course {
  const days = course.days.map((d) => {
    if (d.day !== day || !d.stops[index]) return d;
    const old = d.stops[index];
    const stops = [...d.stops];
    const startMin = clockMin(old.start);
    const oldLen = Math.max(30, clockMin(old.end) - startMin);
    if (edit.type === 'delete') stops.splice(index, 1);
    else if (edit.type === 'move') {
      const j = index + edit.dir;
      if (j < 0 || j >= stops.length) return d;
      [stops[index], stops[j]] = [stops[j], stops[index]];
    }
    else if (edit.type === 'replace') {
      const p = edit.place;
      const len = old.meal ? oldLen : p.durationMin;
      stops[index] = { ...toStop(p, startMin, undefined, old.meal), end: hhmm(startMin + len) };
      markOffSeason(stops[index], [p], d.date);
    } else {
      const len = Math.max(15, Math.min(600, edit.minutes ?? oldLen));
      stops[index] = { name: edit.name.trim().slice(0, 40) || '직접 넣은 일정', kind: old.kind, emoji: '📝', area: edit.area?.trim() || old.area, start: old.start, end: hhmm(startMin + len), cost: Math.max(0, Math.round(edit.cost ?? 0)), ...(old.meal ? { meal: old.meal } : {}), note: '직접 넣음', lat: old.lat, lng: old.lng };
    }
    // 길 다시 계산
    for (let i = 0; i < stops.length; i++) {
      const from = i === 0 ? ctx.hotel : stops[i - 1];
      if (i === 0 && !d.stops[0]?.travel) {
        stops[i] = { ...stops[i] };
        delete stops[i].travel;
        continue;
      }
      stops[i] = { ...stops[i], travel: estimateTravel(from, stops[i], ctx.info, ctx.travelers) };
    }
    if (edit.type === 'move') {
      // 순서를 바꾸면 첫 일정 시작 시각부터 이동·머무는 시간을 더해 다시 매긴다
      const lens = stops.map((x) => Math.max(15, clockMin(x.end) - clockMin(x.start)));
      let t = Math.min(...d.stops.map((x) => clockMin(x.start)));
      for (let i = 0; i < stops.length; i++) {
        if (i > 0) t += stops[i].travel?.minutes ?? 0;
        stops[i] = { ...stops[i], start: hhmm(t), end: hhmm(t + lens[i]) };
        t += lens[i];
      }
    }
    const last = stops[stops.length - 1];
    const back = d.backToHotel && last ? estimateTravel(last, ctx.hotel, ctx.info, ctx.travelers) : undefined;
    const legs = [...stops.map((s) => s.travel).filter((x): x is Travel => !!x), ...(back ? [back] : [])];
    const next: CourseDay = {
      ...d,
      stops,
      distanceKm: Math.round(legs.reduce((a, l) => a + l.km, 0) * 10) / 10,
      cost: stops.reduce((a, s) => a + s.cost + (s.travel?.cost ?? 0), 0) + (back?.cost ?? 0),
    };
    if (back) next.backToHotel = back;
    else delete next.backToHotel;
    return next;
  });
  const perPersonCost = days.reduce((a, d) => a + d.cost, 0);
  const restaurants: CourseStop[] = [];
  for (const s of days.flatMap((d) => d.stops)) if (s.meal && s.placeId && !s.placeId.startsWith('generic-') && !restaurants.some((r) => r.placeId === s.placeId)) restaurants.push(s);
  const names = new Set(days.flatMap((d) => d.stops.map((s) => s.name)));
  return {
    ...course,
    days,
    perPersonCost,
    totalCost: perPersonCost * ctx.travelers,
    totalDistanceKm: Math.round(days.reduce((a, d) => a + d.distanceKm, 0) * 10) / 10,
    restaurants,
    highlights: course.highlights.filter((h) => names.has(h)),
  };
}

// ───────────────────────── 6. 가는 방법 자세히 ─────────────────────────

export interface RouteStep {
  icon: string;
  title: string;
  text: string;
}

const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
/** a에서 b로 가는 방향 (8방위). */
export function bearingName(a: LatLng, b: LatLng): string {
  const toR = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * toR) * Math.cos(b.lat * toR);
  const x = Math.cos(a.lat * toR) * Math.sin(b.lat * toR) - Math.sin(a.lat * toR) * Math.cos(b.lat * toR) * Math.cos((b.lng - a.lng) * toR);
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return DIRS[Math.round(deg / 45) % 8];
}

/**
 * 앞 장소 → 이 장소 단계별 안내. 거리·방향·시간·요금은 좌표로 계산한 추정이고,
 * 실제 노선 이름·역 출구·환승역은 경로 API(Google Routes) 연결 전이라 길찾기 링크에서 확인하게 한다 (지어내지 않는다).
 */
export function routeSteps(from: LatLng & { name: string }, to: LatLng & { name: string }, travel: Travel, info?: Pick<CityInfo, 'transitTip' | 'transitFare'>): RouteStep[] {
  const dir = bearingName(from, to);
  const m = Math.round(travel.km * 1000);
  const dist = m >= 1000 ? `${travel.km}km` : `${Math.max(50, Math.round(m / 10) * 10)}m`;
  if (travel.mode === '도보') {
    return [
      { icon: '🚪', title: `${from.name}에서 출발`, text: `${dir}쪽으로 나와요.` },
      { icon: '🚶', title: `걸어서 약 ${travel.minutes}분`, text: `${dir}쪽으로 약 ${dist}. 큰길을 따라가면 돼요.` },
      { icon: '📍', title: `${to.name} 도착`, text: '입구·간판은 아래 사진과 거리뷰로 미리 확인해 두세요.' },
    ];
  }
  if (travel.mode === '대중교통') {
    const ride = Math.max(4, travel.minutes - 12);
    const transfer = travel.km >= 8;
    return [
      { icon: '🚶', title: '가까운 역까지 걸어가기', text: `${from.name}에서 가장 가까운 역까지 도보 약 5분.` },
      { icon: '🎫', title: '표 사기·교통카드 찍기', text: `1인 약 ${travel.cost.toLocaleString('ko-KR')}원. ${info?.transitTip ?? '교통카드가 있으면 갈아탈 때도 편해요.'}` },
      { icon: '🚇', title: `지하철·전철 약 ${ride}분`, text: `${dir}쪽으로 약 ${travel.km}km.${transfer ? ' 거리가 있어 한 번 갈아탈 수 있어요.' : ' 갈아타지 않고 가는 경우가 많아요.'}` },
      { icon: '🚶', title: '내려서 걸어가기', text: `${to.name}에 가까운 출구로 나와 도보 약 5분.` },
      { icon: 'ℹ️', title: '노선·출구·환승역', text: '정확한 노선 이름, 출구 번호, 환승역은 아래 길찾기(구글 지도 대중교통)에서 실시간으로 확인해요.' },
    ];
  }
  return [
    { icon: '🚕', title: '택시 타기', text: `${from.name} 앞 택시 승강장이나 택시 앱으로 불러요.` },
    { icon: '🗺️', title: `약 ${travel.minutes}분 · ${travel.km}km`, text: `${dir}쪽으로 가요. 1인 약 ${travel.cost.toLocaleString('ko-KR')}원 (일행이 나눠 낸 기준).` },
    { icon: '📱', title: '목적지 보여 주기', text: `기사님께 '${to.name}' 이름이나 지도 화면을 보여 주면 편해요.` },
  ];
}

// ───────────────────────── 이미 예약한 항공·숙소 (건너뛰기) ─────────────────────────

/**
 * '항공권 이미 있음': 검색 없이 다음 단계로 가려고 쓰는 자리표시 항공편. 값은 0원 (이미 낸 돈은 결제 내역으로 들어온다).
 * 시간은 오전 9시 출발·마지막 날 저녁 6시 귀국으로 두고, 일정에서 고칠 수 있다.
 */
export function ownFlight(req: PlanRequest, info: Pick<CityInfo, 'airport' | 'flightMin'>, at?: { departTime?: string; returnTime?: string }): FlightOffer {
  const dep = at?.departTime && /^\d{2}:\d{2}$/.test(at.departTime) ? at.departTime : '09:00';
  const ret = at?.returnTime && /^\d{2}:\d{2}$/.test(at.returnTime) ? at.returnTime : '18:00';
  const add = (hhmm: string, min: number) => {
    const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + min;
    return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  const dur = info.flightMin || 150;
  return {
    id: 'own-flight',
    airline: '이미 예약한 항공권',
    outbound: { flightNo: '', from: homeAirport(req.country), to: info.airport, departAt: `${req.startDate}T${dep}`, arriveAt: `${req.startDate}T${add(dep, dur)}`, durationMin: dur, stops: 0 },
    inbound: { flightNo: '', from: info.airport, to: homeAirport(req.country), departAt: `${req.endDate}T${ret}`, arriveAt: `${req.endDate}T${add(ret, dur)}`, durationMin: dur, stops: 0 },
    pricePerPerson: 0,
    totalPrice: 0,
    baggage: '',
    cabin: '',
    seatsLeft: 0,
    provider: '이미 예약함',
    tags: ['이미 예약함'],
  };
}

/**
 * '항공권(교통편) 없이 넘어가기': 아직 표를 안 정했을 때 쓰는 0원 자리표시 (Son 2026-12-27, 국내 여행).
 * 일정에는 교통편을 넣지 않고, 첫날 낮 12시 도착·마지막 날 저녁 6시 출발로 잡아 코스를 짠다.
 */
export function skippedTransport(req: PlanRequest): FlightOffer {
  const leg = (at: string): FlightLeg => ({ flightNo: '', from: req.city, to: req.city, departAt: at, arriveAt: at, durationMin: 0, stops: 0 });
  return {
    id: 'skip-transport',
    airline: isDomesticGround(req) ? '교통편 나중에' : '항공권 나중에',
    outbound: leg(`${req.startDate}T12:00`),
    inbound: leg(`${req.endDate}T18:00`),
    pricePerPerson: 0,
    totalPrice: 0,
    baggage: '',
    cabin: '',
    seatsLeft: 0,
    provider: '',
    tags: [],
    mode: 'none',
    skipped: true,
  };
}

/** '숙소 이미 있음': 시내 중심(또는 받은 좌표)에 둔 0원 숙소. 이름은 사용자가 적은 값. */
export function ownHotel(req: PlanRequest, info: Pick<CityInfo, 'center'>, opts: { name?: string; lat?: number; lng?: number; area?: string } = {}): HotelOffer {
  const nights = Math.max(0, Math.round((Date.parse(`${req.endDate}T00:00:00Z`) - Date.parse(`${req.startDate}T00:00:00Z`)) / 864e5));
  return {
    id: 'own-hotel',
    name: opts.name?.trim() || '이미 예약한 숙소',
    area: opts.area?.trim() || req.city,
    lat: opts.lat ?? info.center.lat,
    lng: opts.lng ?? info.center.lng,
    stars: 0,
    rating: 0,
    reviewCount: 0,
    nightlyRate: 0,
    rooms: 1,
    nights,
    checkIn: req.startDate,
    checkOut: req.endDate,
    totalPrice: 0,
    distanceKm: 0,
    amenities: [],
    freeCancel: false,
    emoji: '🏨',
    provider: '이미 예약함',
    tags: ['이미 예약함'],
  };
}

// ───────────────────────── 예약 사이트로 가는 링크 ─────────────────────────

/** 항공권 예약 링크: 검색 결과에 주소가 있으면 그것, 없으면 구글 항공권 검색 (같은 날짜·노선). */
export function flightBookingUrl(f: FlightOffer): string {
  if (f.bookingUrl && /^https:\/\//.test(f.bookingUrl)) return f.bookingUrl;
  const q = `Flights from ${f.outbound.from} to ${f.outbound.to} on ${f.outbound.departAt.slice(0, 10)} through ${f.inbound.departAt.slice(0, 10)}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}&hl=ko&curr=KRW`;
}

/** 호텔 예약 링크: 검색 결과 주소, 없으면 구글 호텔 검색 (이름·도시·날짜). */
export function hotelBookingUrl(h: HotelOffer, city: string): string {
  if (h.bookingUrl && /^https:\/\//.test(h.bookingUrl)) return h.bookingUrl;
  return `https://www.google.com/travel/hotels?q=${encodeURIComponent(`${h.name} ${city}`)}&checkin=${h.checkIn}&checkout=${h.checkOut}&hl=ko&curr=KRW`;
}
