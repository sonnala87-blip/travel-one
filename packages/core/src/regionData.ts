/**
 * 실제로 조사한 지역 데이터 (명소·맛집·숙소·선물·기온·성수기·축제). Son 2026-12-27.
 *
 * 데이터는 regions/에 있고 scripts/import-places.mjs가 조사 결과에서 만든다.
 * 조사가 끝난 도시는 이 데이터로 코스를 짜고, 아직 없는 도시는 화면에서 '예시'라고 분명히 알린다.
 */
import type { Place } from './autoPlanData.js';
import { REGIONS } from './regions/index.js';

export type Crowd = 'peak' | 'normal' | 'low';

export interface MonthClimate {
  avg?: number;
  high?: number;
  low?: number;
  /** 한 달 중 비 온 날 (조금이라도). */
  rainDays?: number;
  snowDays?: number;
}

export interface RegionHotel {
  name: string;
  area: string;
  lat: number;
  lng: number;
  stars?: number;
  /** 확인한 때의 1박 최저가 (원). */
  priceFrom?: number;
  priceBasis?: string;
  /** 지도에 등록된 실제 호텔이지만 추천 글로 확인한 곳은 아님. */
  listedOnly?: boolean;
  phone?: string;
  website?: string;
  source?: string;
}

export interface RegionGift {
  name: string;
  area?: string;
  where?: string;
  price?: number;
  hours?: string;
  note?: string;
  address?: string;
  source?: string;
}

export interface RegionFestival {
  name: string;
  start?: string;
  end?: string;
  /** 날짜가 아직 발표되지 않았을 때 대략의 시기 (예: '2027-01'). */
  when?: string;
  place?: string;
  lat?: number;
  lng?: number;
  confirmed: boolean;
  /** 발표 전일 때 날짜의 근거 (예: '지난 회차 날짜, 다음 일정은 발표 전'). start·end는 지난 회차 날짜다. */
  basis?: string;
  source?: string;
}

/** 위치를 확인하지 못해 코스에는 넣지 않는 곳. */
export interface UnplacedPlace {
  name: string;
  kind: Place['kind'];
  emoji: string;
  area?: string;
  hours?: string;
  cost?: number;
  note?: string;
  tip?: string;
  source?: string;
}

export interface RegionData {
  country: string;
  city: string;
  /** 조사한 날. */
  checkedAt: string;
  center: { lat: number; lng: number };
  places: Place[];
  unplaced: UnplacedPlace[];
  hotels: RegionHotel[];
  gifts: RegionGift[];
  /** 1~12월. */
  climate?: MonthClimate[];
  season?: Crowd[];
  seasonNotes: Array<{ kind?: string; months?: number[]; note?: string; source?: string }>;
  festivals: RegionFestival[];
}

export function regionFor(country: string, city: string): RegionData | undefined {
  return REGIONS.find((r) => r.country === country && r.city === city);
}

/** 조사가 끝난 도시. */
export const checkedCities = (country?: string): string[] => REGIONS.filter((r) => !country || r.country === country).map((r) => r.city);

const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const monthOf = (iso: string) => Number(iso.slice(5, 7));

/** 그날 쉬는 곳인지 (정기 휴무 요일, 매월 n째 요일, 해마다 쉬는 날). */
export function isClosedOn(p: Pick<Place, 'closedWeekdays' | 'closedNth' | 'closedDates'>, iso: string): boolean {
  const wd = weekdayOf(iso);
  if (p.closedWeekdays?.includes(wd)) return true;
  const md = iso.slice(5);
  if (p.closedDates?.some(([a, b]) => (a <= b ? a <= md && md <= b : md >= a || md <= b))) return true;
  const nth = Math.ceil(Number(iso.slice(8, 10)) / 7);
  const last = new Date(Date.parse(`${iso}T00:00:00Z`) + 7 * 864e5).getUTCMonth() + 1 !== monthOf(iso);
  return !!p.closedNth?.some(([n, w, months]) => w === wd && (!months || months.includes(monthOf(iso))) && (n === 0 || n === nth || (n === -1 && last)));
}

/** 그날과 겹치는, 날짜가 발표된 축제. */
export const festivalsOn = (r: RegionData | undefined, iso: string): RegionFestival[] =>
  (r?.festivals ?? []).filter((f) => f.confirmed && f.start && f.start <= iso && iso <= (f.end ?? f.start));

/** 축제가 열리는 곳이 목록에 있는 장소면 그 장소 (예: '성산일출봉 일원' → 성산일출봉). */
export const festivalPlace = (f: RegionFestival, places: Place[]): Place | undefined => (f.place ? places.find((p) => p.name.length >= 3 && f.place!.includes(p.name)) : undefined);

/** 그 달에 날씨 때문에 실내가 나은 정도 (0~1). 비가 잦거나 아주 춥거나 더우면 커진다. */
export function indoorNeed(c: MonthClimate | undefined): number {
  if (!c) return 0;
  const rain = Math.max(0, Math.min(1, ((c.rainDays ?? 8) - 8) / 10));
  const cold = c.avg != null ? Math.max(0, Math.min(1, (8 - c.avg) / 10)) : 0;
  const hot = c.avg != null ? Math.max(0, Math.min(1, (c.avg - 25) / 6)) : 0;
  return Math.min(1, rain * 0.6 + Math.max(cold, hot) * 0.7);
}

/** 이어진 달을 묶어 쓴다: [3, 4, 11] → '3~4월·11월', [11, 12, 1, 2] → '11~2월'. */
export function monthRange(months: number[]): string {
  if (months.length >= 12) return '1년 내내';
  const has = new Set(months);
  const next = (m: number) => (m % 12) + 1;
  const starts = [...has].filter((m) => !has.has(((m + 10) % 12) + 1)).sort((a, b) => a - b);
  return starts
    .map((a) => {
      let b = a;
      while (has.has(next(b))) b = next(b);
      return a === b ? `${a}월` : `${a}~${b}월`;
    })
    .join('·');
}

export interface OffSeason {
  /** true면 가도 볼 수 없는 곳: 추천하지 않는다. false면 갈 수는 있지만 제철이 아니다. */
  skip: boolean;
  text: string;
}

/** 그날이 이 장소의 철과 안 맞으면 이유. 맞거나 철을 안 타면 undefined. */
export function offSeason(p: Pick<Place, 'seasonal'>, iso: string): OffSeason | undefined {
  const x = p.seasonal;
  const m = monthOf(iso);
  if (!x || x.months.includes(m)) return undefined;
  const when = monthRange(x.months);
  // 닫는 달이 짧으면 '10~7월에 열어요'보다 닫는 달을 말하는 편이 알아듣기 쉽다
  const shut = Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => !x.months.includes(n));
  if (x.off === 'closed' && shut.length <= 3) return { skip: true, text: `${monthRange(shut)}에는 쉬어요` };
  if (x.off === 'closed') return { skip: true, text: `${m}월에는 쉬어요. ${when}에 열어요` };
  return { skip: x.off === 'gone', text: `${x.what} 시기는 ${when}이에요` };
}

/** 철이 안 맞는 곳 대신 갈 만한 곳: 같은 도시에서 그날 갈 수 있고, 종류가 같거나 그때가 제철이고, 이름난 곳부터. */
export function seasonAlternatives(p: Place, iso: string, places: Place[], limit = 2): Place[] {
  const m = monthOf(iso);
  const km = (q: Place) => Math.hypot((q.lat - p.lat) * 111, (q.lng - p.lng) * 111 * Math.cos((p.lat * Math.PI) / 180));
  const score = (q: Place) => q.popularity + (q.kind === p.kind ? 1.5 : 0) + (q.seasonal?.months.includes(m) || q.months?.includes(m) ? 3 : 0) - Math.min(km(q), 60) * 0.06;
  return places
    .filter((q) => q.id !== p.id && !['food', 'cafe', 'shop'].includes(q.kind) && !offSeason(q, iso) && !(q.months?.length && !q.months.includes(m)) && !isClosedOn(q, iso))
    .sort((a, b) => score(b) - score(a))
    .slice(0, limit);
}

/** 계절·날씨·그날 축제로 장소 점수에 더할 값. */
export function seasonScore(p: Place, iso: string, r: RegionData | undefined): number {
  let s = 0;
  const m = monthOf(iso);
  if (p.months?.length) s += p.months.includes(m) ? 3 : -8;
  else if (p.seasonal && p.seasonal.off !== 'closed') s += p.seasonal.months.includes(m) ? 3 : -2;
  const need = indoorNeed(r?.climate?.[m - 1]);
  if (p.indoor === true) s += need * 3;
  else if (p.indoor === false) s -= need * 1.5;
  if (festivalsOn(r, iso).some((f) => festivalPlace(f, [p]))) s += 8;
  return s;
}

export interface SeasonInfo {
  /** 여행 기간이 걸친 달. */
  months: number[];
  climate?: MonthClimate;
  crowd?: Crowd;
  crowdNote?: string;
  /** 여행 기간에 열리는, 날짜가 발표된 축제. */
  festivals: RegionFestival[];
  /** 해마다 이맘때 열리지만 이번 날짜는 아직 발표되지 않은 축제. */
  maybeFestivals: RegionFestival[];
  checkedAt: string;
}

/** 이 여행 시기의 기온·붐빔·축제. 조사하지 않은 도시면 undefined. */
export function seasonInfo(req: { country: string; city: string; startDate: string; endDate: string }): SeasonInfo | undefined {
  const r = regionFor(req.country, req.city);
  if (!r) return undefined;
  const months: number[] = [];
  for (let t = Date.parse(`${req.startDate}T00:00:00Z`); t <= Date.parse(`${req.endDate}T00:00:00Z`); t += 864e5) {
    const m = new Date(t).getUTCMonth() + 1;
    if (!months.includes(m)) months.push(m);
  }
  const rank: Crowd[] = ['low', 'normal', 'peak'];
  const crowd = r.season ? months.map((m) => r.season![m - 1]).sort((a, b) => rank.indexOf(b) - rank.indexOf(a))[0] : undefined;
  const kind = crowd === 'low' ? ['off', 'low'] : ['peak'];
  const ym = new Set(months.map((m) => `${(m < Number(req.startDate.slice(5, 7)) ? req.endDate : req.startDate).slice(0, 4)}-${String(m).padStart(2, '0')}`));
  return {
    months,
    climate: r.climate?.[months[0] - 1],
    crowd,
    crowdNote: crowd && crowd !== 'normal' ? r.seasonNotes.find((n) => kind.includes(n.kind ?? '') && n.months?.some((m) => months.includes(m)))?.note : undefined,
    festivals: r.festivals.filter((f) => f.confirmed && f.start && f.start <= req.endDate && (f.end ?? f.start) >= req.startDate),
    maybeFestivals: r.festivals.filter((f) => !f.confirmed && (f.when ? ym.has(f.when.slice(0, 7)) : !!f.start && months.includes(monthOf(f.start)))),
    checkedAt: r.checkedAt,
  };
}

/** 장소 자료의 상태: 조사함 / 이름만 실제인 예시 / 이름까지 가상인 예시. */
export type PlaceDataLevel = 'checked' | 'rough' | 'made-up';
