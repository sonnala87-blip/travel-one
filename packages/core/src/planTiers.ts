/**
 * 여행 계획하기 목록(항공·호텔·코스)을 저가형·균형형·고급형으로 나누고 정렬한다.
 *
 * 등급은 금액만 보지 않는다. 목록 안에서 서로 비교해 0~1 '수준'을 매긴다.
 * - 항공: 가격 70% + 출발 시간대 15% (낮 출발·오후 귀국이 좋음) + 직항 10% + 비행시간 5%
 * - 호텔: 가격 60% + 성급 15% + 위치(시내 중심까지 가까움) 15% + 평점 10%
 * - 코스: 1인 현지 경비 60% + 택시 이동 비율 20% + 여유(하루 장소 수가 적음) 20%
 * 수준이 낮은 쪽부터 3등분해 저가형 → 균형형 → 고급형. 모두 같으면 전부 균형형.
 */
import type { Course, FlightOffer, HotelOffer } from './autoPlan.js';

export type PlanTier = 'budget' | 'balanced' | 'premium';

export const TIER_LABEL: Record<PlanTier, string> = { budget: '저가형', balanced: '균형형', premium: '고급형' };
export const TIER_EMOJI: Record<PlanTier, string> = { budget: '💰', balanced: '⚖️', premium: '💎' };
export const TIERS: PlanTier[] = ['budget', 'balanced', 'premium'];

export interface Tiered<T> {
  item: T;
  tier: PlanTier;
  /** 0(가장 저렴·소박) ~ 1(가장 비싸고 편함). */
  level: number;
  /** 왜 이 등급인지 짧은 말 (예: '최저가', '새벽 출발', '직항'). */
  reasons: string[];
  /** 처음 받은 순서 (추천순). */
  rank: number;
}

/** 목록 안에서 0~1로 맞춘다. 모두 같으면 0.5. */
function norm(values: number[]): (v: number) => number {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return (v) => (hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo));
}

function assign<T>(items: T[], levels: number[], reasons: string[][]): Array<Tiered<T>> {
  const n = items.length;
  const flat = n > 0 && Math.max(...levels) - Math.min(...levels) < 1e-6;
  const order = levels.map((lv, i) => ({ lv, i })).sort((a, b) => a.lv - b.lv || a.i - b.i);
  const tierOf = new Array<PlanTier>(n);
  order.forEach(({ i }, pos) => {
    if (flat || n === 1) tierOf[i] = 'balanced';
    else if (n === 2) tierOf[i] = pos === 0 ? 'budget' : 'premium';
    else tierOf[i] = TIERS[Math.min(2, Math.floor((pos * 3) / n))];
  });
  return items.map((item, i) => ({ item, tier: tierOf[i], level: Math.round(levels[i] * 1000) / 1000, reasons: reasons[i], rank: i }));
}

const hourOf = (stamp: string) => Number(stamp.slice(11, 13)) + Number(stamp.slice(14, 16)) / 60;

/** 가는 편 출발 시각이 얼마나 편한지 (0~1). 오전·낮 출발이 가장 좋다. */
export function departComfort(stamp: string): number {
  const h = hourOf(stamp);
  if (h >= 8 && h < 13) return 1;
  if ((h >= 6 && h < 8) || (h >= 13 && h < 18)) return 0.7;
  if (h >= 18 && h < 22) return 0.4;
  return 0.1;
}

/** 오는 편 출발 시각이 얼마나 편한지 (0~1). 마지막 날을 오래 쓰는 오후·저녁 출발이 좋다. */
export function returnComfort(stamp: string): number {
  const h = hourOf(stamp);
  if (h >= 14 && h < 21) return 1;
  if (h >= 10 && h < 14) return 0.7;
  if ((h >= 6 && h < 10) || (h >= 21 && h < 23)) return 0.4;
  return 0.1;
}

const timeWord = (stamp: string) => {
  const h = hourOf(stamp);
  return h < 6 ? '새벽' : h < 12 ? '오전' : h < 18 ? '오후' : '밤';
};

export function classifyFlights(list: FlightOffer[]): Array<Tiered<FlightOffer>> {
  if (!list.length) return [];
  const price = norm(list.map((f) => f.pricePerPerson));
  const durs = list.map((f) => f.outbound.durationMin + f.inbound.durationMin);
  const dur = norm(durs);
  const minP = Math.min(...list.map((f) => f.pricePerPerson));
  const maxP = Math.max(...list.map((f) => f.pricePerPerson));
  const levels: number[] = [];
  const reasons: string[][] = [];
  for (const f of list) {
    const time = (departComfort(f.outbound.departAt) + returnComfort(f.inbound.departAt)) / 2;
    const direct = f.outbound.stops + f.inbound.stops === 0 ? 1 : 0;
    levels.push(price(f.pricePerPerson) * 0.7 + time * 0.15 + direct * 0.1 + (1 - dur(f.outbound.durationMin + f.inbound.durationMin)) * 0.05);
    const r: string[] = [];
    if (f.pricePerPerson === minP) r.push('최저가');
    else if (f.pricePerPerson === maxP && maxP > minP) r.push('가장 비쌈');
    r.push(`${timeWord(f.outbound.departAt)} 출발`, `${timeWord(f.inbound.departAt)} 귀국`);
    r.push(direct ? '직항' : '경유');
    reasons.push(r);
  }
  return assign(list, levels, reasons);
}

export function classifyHotels(list: HotelOffer[]): Array<Tiered<HotelOffer>> {
  if (!list.length) return [];
  const price = norm(list.map((h) => h.nightlyRate));
  const stars = norm(list.map((h) => h.stars));
  const dist = norm(list.map((h) => h.distanceKm));
  const rating = norm(list.map((h) => h.rating));
  const minP = Math.min(...list.map((h) => h.nightlyRate));
  return assign(
    list,
    list.map((h) => price(h.nightlyRate) * 0.6 + stars(h.stars) * 0.15 + (1 - dist(h.distanceKm)) * 0.15 + rating(h.rating) * 0.1),
    list.map((h) => [h.nightlyRate === minP && !h.priceEstimated ? '최저가' : '', h.stars ? `${h.stars}성급` : '', h.distanceKm <= 1.5 ? '중심가' : `중심까지 ${h.distanceKm}km`, h.rating ? `평점 ${h.rating.toFixed(1)}` : ''].filter(Boolean)),
  );
}

export function classifyCourses(list: Course[]): Array<Tiered<Course>> {
  if (!list.length) return [];
  const cost = norm(list.map((c) => c.perPersonCost));
  const taxiShare = list.map((c) => {
    const legs = c.days.flatMap((d) => [...d.stops.map((s) => s.travel), d.backToHotel]).filter((x) => !!x);
    return legs.length ? legs.filter((l) => l!.mode === '택시').length / legs.length : 0;
  });
  const busy = list.map((c) => {
    const active = c.days.filter((d) => d.stops.length);
    return active.length ? active.reduce((a, d) => a + d.stops.length, 0) / active.length : 0;
  });
  const taxi = norm(taxiShare);
  const pace = norm(busy);
  // 쓰는 수준(style)이 정해진 코스면 그 등급을 따른다 (같은 수준 안에서만 비용으로 순서)
  const STYLE_LEVEL = { budget: 0, balanced: 1, premium: 2 } as const;
  const styled = list.every((c) => c.style);
  return assign(
    list,
    list.map((c, i) => (styled ? STYLE_LEVEL[c.style!] * 10 : 0) + cost(c.perPersonCost) * 0.6 + taxi(taxiShare[i]) * 0.2 + (1 - pace(busy[i])) * 0.2),
    list.map((c, i) => [`하루 ${Math.round(busy[i] * 10) / 10}곳`, taxiShare[i] > 0 ? `택시 ${Math.round(taxiShare[i] * 100)}%` : '대중교통·도보', `이동 ${c.totalDistanceKm}km`]),
  );
}

/** rec 추천순 · price 금액 · time 시간대·위치·이동 · extra 목록마다 하나 더 (항공 비행시간, 호텔 평점, 코스 장소 수). */
export type SortKey = 'rec' | 'price' | 'time' | 'extra';
export type SortDir = 'asc' | 'desc';

/**
 * 등급 칸(전체 또는 한 등급)으로 거른 뒤 정렬한다.
 * rec: 처음 추천순 (desc면 거꾸로). 나머지는 key가 돌려준 숫자로 오름·내림차순. 같으면 추천순.
 */
export function filterSort<T>(list: Array<Tiered<T>>, tier: PlanTier | 'all', key: SortKey, dir: SortDir, value: (item: T, key: Exclude<SortKey, 'rec'>) => number): Array<Tiered<T>> {
  const sign = dir === 'asc' ? 1 : -1;
  return list
    .filter((x) => tier === 'all' || x.tier === tier)
    .slice()
    .sort((a, b) => (key === 'rec' ? (a.rank - b.rank) * sign : (value(a.item, key) - value(b.item, key)) * sign || a.rank - b.rank));
}

/** 정렬 기준에 쓰는 숫자. */
export const flightSortValue = (f: FlightOffer, key: Exclude<SortKey, 'rec'>) => (key === 'price' ? f.pricePerPerson : key === 'time' ? hourOf(f.outbound.departAt) : f.outbound.durationMin + f.inbound.durationMin);
export const hotelSortValue = (h: HotelOffer, key: Exclude<SortKey, 'rec'>) => (key === 'price' ? h.nightlyRate : key === 'time' ? h.distanceKm : h.rating);
export const courseSortValue = (c: Course, key: Exclude<SortKey, 'rec'>) => (key === 'price' ? c.perPersonCost : key === 'time' ? c.totalDistanceKm : c.days.reduce((a, d) => a + d.stops.length, 0));
