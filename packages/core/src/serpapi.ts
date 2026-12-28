/**
 * SerpApi(구글 항공권·구글 호텔·구글 지도 검색 결과) 응답 → 앱 데이터.
 *
 * 테스트 단계에서 키 하나로 실제 항공·숙박·장소·대중교통 경로를 보려고 쓴다.
 * 키는 서버에만 두고(SERPAPI_KEY), 서버가 부른 결과를 여기 함수로 바꿔 앱에 준다.
 * 여기에는 네트워크 호출이 없다 (요청 값 만들기와 응답 바꾸기만).
 *
 * 주의: 구글 검색 결과를 대신 받아오는 방식이라 정식 출시용이 아니다. 출시 때는 제휴 API로 바꾼다.
 */
import type { CityInfo, FlightLeg, FlightOffer, HotelOffer, HotelQuery, Place, PlaceKind, PlanRequest } from './autoPlan.js';
import type { TransitLeg, TransitMode, TransitPlan, TransitRoute } from './transit.js';

export const SERPAPI_PROVIDER = 'Google';

// ───────────────────────── 항공 (engine=google_flights) ─────────────────────────

export interface SerpFlightSegment {
  departure_airport?: { id?: string; name?: string; time?: string };
  arrival_airport?: { id?: string; name?: string; time?: string };
  duration?: number;
  airline?: string;
  flight_number?: string;
  travel_class?: string;
  overnight?: boolean;
}

export interface SerpFlightOption {
  flights?: SerpFlightSegment[];
  layovers?: Array<{ duration?: number; name?: string; id?: string }>;
  total_duration?: number;
  price?: number;
  type?: string;
  departure_token?: string;
  booking_token?: string;
}

export interface SerpFlightsResponse {
  best_flights?: SerpFlightOption[];
  other_flights?: SerpFlightOption[];
  error?: string;
}

/** 왕복 검색 (가는 편 목록 + 왕복 가격). 돌아오는 편은 departure_token으로 한 번 더 부른다. */
export function serpFlightParams(req: PlanRequest, arrivalAirport: string): Record<string, string> {
  return {
    engine: 'google_flights',
    departure_id: req.origin ?? 'ICN',
    arrival_id: arrivalAirport,
    outbound_date: req.startDate,
    return_date: req.endDate,
    type: '1',
    adults: String(req.travelers),
    currency: 'KRW',
    hl: 'ko',
    gl: 'kr',
  };
}

const flightOptions = (r: SerpFlightsResponse) => [...(r.best_flights ?? []), ...(r.other_flights ?? [])].filter((o) => o.flights?.length && Number.isFinite(o.price));

/** '2026-12-10 15:10' → '2026-12-10T15:10'. */
const isoMinute = (t?: string) => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/.exec(t ?? '');
  return m ? `${m[1]}T${m[2].padStart(2, '0')}:${m[3]}` : '';
};

function legOf(o: SerpFlightOption): FlightLeg | null {
  const segs = o.flights ?? [];
  const first = segs[0];
  const last = segs[segs.length - 1];
  const departAt = isoMinute(first?.departure_airport?.time);
  const arriveAt = isoMinute(last?.arrival_airport?.time);
  if (!first || !last || !departAt || !arriveAt) return null;
  return {
    flightNo: segs.map((s) => (s.flight_number ?? '').replace(/\s+/g, '')).filter(Boolean).join(' · ') || '-',
    from: first.departure_airport?.id ?? '',
    to: last.arrival_airport?.id ?? '',
    departAt,
    arriveAt,
    durationMin: o.total_duration ?? segs.reduce((a, s) => a + (s.duration ?? 0), 0),
    stops: segs.length - 1,
  };
}

const airlineOf = (o: SerpFlightOption) => {
  const names = [...new Set((o.flights ?? []).map((s) => s.airline).filter(Boolean))];
  return names.join(' + ') || '항공사';
};

/**
 * 가는 편 응답 + 돌아오는 편 응답 → FlightOffer.
 * 가는 편 가격은 일행 전체 왕복 가격이다 (구글 항공권은 인원 전체 가격을 보여 준다).
 * 돌아오는 편은 가는 편과 같은 항공사를 먼저 고르고, 없으면 첫 번째 편을 붙인다.
 */
export function parseSerpFlights(outbound: SerpFlightsResponse, inbound: SerpFlightsResponse | null, travelers: number, limit = 8): FlightOffer[] {
  const backs = (inbound ? flightOptions(inbound) : []).map((o) => ({ o, leg: legOf(o) })).filter((b): b is { o: SerpFlightOption; leg: FlightLeg } => !!b.leg);
  const out: FlightOffer[] = [];
  for (const o of flightOptions(outbound)) {
    if (out.length >= limit) break;
    const leg = legOf(o);
    if (!leg) continue;
    const airline = airlineOf(o);
    const back = backs.find((b) => airlineOf(b.o) === airline) ?? backs[0];
    if (!back) continue;
    const total = Math.round(o.price ?? 0);
    const n = Math.max(1, travelers);
    out.push({
      id: `serp-${leg.flightNo}-${leg.departAt}`.replace(/[^\w-]/g, ''),
      airline,
      outbound: leg,
      inbound: back.leg,
      pricePerPerson: Math.round(total / n / 100) * 100,
      totalPrice: total,
      baggage: '수하물 규정은 예약 사이트에서 확인',
      cabin: o.flights?.[0]?.travel_class === 'Economy' || !o.flights?.[0]?.travel_class ? '일반석' : o.flights[0].travel_class!,
      seatsLeft: 0,
      provider: `${SERPAPI_PROVIDER} 항공권`,
      tags: [],
    });
  }
  return out;
}

/** 가는 편 가운데 돌아오는 편을 물어볼 것 (첫 번째 = 구글 추천 1순위). */
export const serpDepartureToken = (r: SerpFlightsResponse) => flightOptions(r).find((o) => o.departure_token)?.departure_token;

// ───────────────────────── 호텔 (engine=google_hotels) ─────────────────────────

interface SerpRate {
  lowest?: string;
  extracted_lowest?: number;
  extracted_before_taxes_fees?: number;
}
export interface SerpHotel {
  type?: string;
  name?: string;
  link?: string;
  property_token?: string;
  gps_coordinates?: { latitude?: number; longitude?: number };
  rate_per_night?: SerpRate;
  total_rate?: SerpRate;
  hotel_class?: string;
  extracted_hotel_class?: number;
  overall_rating?: number;
  reviews?: number;
  amenities?: string[];
  images?: Array<{ thumbnail?: string; original_image?: string }>;
  nearby_places?: Array<{ name?: string }>;
  description?: string;
}
export interface SerpHotelsResponse {
  properties?: SerpHotel[];
  error?: string;
}

export function serpHotelParams(q: HotelQuery): Record<string, string> {
  return {
    engine: 'google_hotels',
    q: `${q.city} 호텔`,
    check_in_date: q.checkIn,
    check_out_date: q.checkOut,
    adults: String(Math.max(1, q.travelers)),
    currency: 'KRW',
    hl: 'ko',
    gl: 'kr',
  };
}

const AMENITY_KO: Array<[RegExp, string]> = [
  [/breakfast|조식/i, '조식'],
  [/pool|수영장/i, '수영장'],
  [/fitness|gym|피트니스/i, '피트니스'],
  [/wi-?fi|와이파이|인터넷/i, '와이파이'],
  [/kitchen|주방/i, '주방'],
  [/laundry|세탁/i, '세탁'],
  [/spa|스파/i, '스파'],
  [/parking|주차/i, '주차'],
  [/air.?condition|에어컨/i, '에어컨'],
];

/** 호텔 응답 → HotelOffer. center는 시내 중심 (거리 계산용). */
export function parseSerpHotels(r: SerpHotelsResponse, q: HotelQuery, center: { lat: number; lng: number }, nights: number, limit = 12): HotelOffer[] {
  const out: HotelOffer[] = [];
  for (const h of r.properties ?? []) {
    if (out.length >= limit) break;
    const lat = h.gps_coordinates?.latitude;
    const lng = h.gps_coordinates?.longitude;
    const nightly = h.rate_per_night?.extracted_lowest;
    if (!h.name || lat == null || lng == null || !nightly) continue;
    const stars = h.extracted_hotel_class ?? 0;
    const amenities = [...new Set((h.amenities ?? []).flatMap((a) => AMENITY_KO.filter(([re]) => re.test(a)).map(([, ko]) => ko)))];
    const nightlyRate = Math.round(nightly / 100) * 100;
    const freeCancel = (h.amenities ?? []).some((a) => /free cancel|무료 취소/i.test(a));
    out.push({
      id: `serp-${h.property_token ?? h.name}`.replace(/[^\w가-힣-]/g, '').slice(0, 80),
      name: h.name,
      area: h.nearby_places?.[0]?.name ? `${h.nearby_places[0].name} 근처` : q.city,
      areaNote: h.description?.slice(0, 60),
      lat,
      lng,
      stars,
      // 구글 평점은 5점 만점 → 10점 만점
      rating: Math.round((h.overall_rating ?? 0) * 20) / 10,
      reviewCount: h.reviews ?? 0,
      nightlyRate,
      rooms: q.rooms,
      nights,
      checkIn: q.checkIn,
      checkOut: q.checkOut,
      totalPrice: nightlyRate * nights * q.rooms,
      distanceKm: Math.round(kmBetween(center, { lat, lng }) * 10) / 10,
      amenities,
      freeCancel,
      emoji: stars >= 5 ? '🏰' : stars >= 4 ? '🏨' : h.type && /rental|숙소/i.test(h.type) ? '🏠' : '🏢',
      provider: `${SERPAPI_PROVIDER} 호텔`,
      tags: [],
      ...(h.link && /^https:\/\//.test(h.link) ? { bookingUrl: h.link } : {}),
    });
  }
  return out;
}

function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ───────────────────────── 장소 (engine=google_maps) ─────────────────────────

export interface SerpLocal {
  title?: string;
  place_id?: string;
  data_id?: string;
  gps_coordinates?: { latitude?: number; longitude?: number };
  rating?: number;
  reviews?: number;
  price?: string;
  type?: string;
  types?: string[];
  address?: string;
  hours?: string;
  operating_hours?: Record<string, string>;
  phone?: string;
  website?: string;
  description?: string;
  thumbnail?: string;
}
export interface SerpMapsResponse {
  local_results?: SerpLocal[];
  error?: string;
}

/** 도시마다 물어볼 장소 검색어. 관광지·맛집·카페 3번이면 코스를 만들 수 있다. */
export const SERP_PLACE_QUERIES: Array<{ kind: PlaceKind; q: (city: string) => string }> = [
  { kind: 'sight', q: (city) => `${city} 관광 명소` },
  { kind: 'food', q: (city) => `${city} 맛집` },
  { kind: 'cafe', q: (city) => `${city} 카페` },
];

export function serpPlaceParams(query: string, center?: { lat: number; lng: number }): Record<string, string> {
  return {
    engine: 'google_maps',
    type: 'search',
    q: query,
    hl: 'ko',
    ...(center ? { ll: `@${center.lat},${center.lng},13z` } : {}),
  };
}

/** 구글 장소 종류 → 앱 장소 종류. 검색어 종류(fallback)를 기본으로 하고 종류 이름으로 고친다. */
function kindOf(l: SerpLocal, fallback: PlaceKind): PlaceKind {
  const t = [l.type, ...(l.types ?? [])].filter(Boolean).join(' ').toLowerCase();
  if (fallback !== 'sight') return /카페|cafe|coffee|커피|베이커리|bakery|디저트/.test(t) ? 'cafe' : fallback;
  if (/시장|market/.test(t)) return 'market';
  if (/공원|park|garden|정원|산|mountain|해변|beach|자연|호수|lake/.test(t)) return 'nature';
  if (/쇼핑|shopping|mall|백화점|상점가|아울렛/.test(t)) return 'shopping';
  if (/야경|night|bar|술집|전망대|observation/.test(t) && /night|야|bar|술/.test(t)) return 'night';
  if (/음식점|restaurant|식당/.test(t)) return 'food';
  return 'sight';
}

const STAY_MIN: Record<PlaceKind, number> = { sight: 75, food: 60, cafe: 40, market: 60, shopping: 70, night: 70, nature: 60 };
/** 1인 예상 비용 (원): 가격 정보가 없을 때의 대략적인 값. */
const COST_KRW: Record<PlaceKind, number> = { sight: 10000, food: 18000, cafe: 7000, market: 10000, shopping: 0, night: 15000, nature: 0 };
const EMOJI: Record<PlaceKind, string> = { sight: '📍', food: '🍽️', cafe: '☕', market: '🛒', shopping: '🛍️', night: '🌙', nature: '🌳' };

/** 오늘 요일의 영업시간 한 줄 (없으면 hours 문구). */
function hoursOf(l: SerpLocal): string | undefined {
  const oh = l.operating_hours;
  if (oh) {
    const vals = Object.values(oh);
    if (vals.length && vals.every((v) => v === vals[0])) return vals[0];
    if (vals.length) return Object.entries(oh).slice(0, 2).map(([d, v]) => `${d} ${v}`).join(' · ');
  }
  return l.hours;
}

/** 리뷰 수·평점 → 인기도 1~5. */
function popularityOf(l: SerpLocal): number {
  const n = l.reviews ?? 0;
  const base = n >= 20000 ? 5 : n >= 5000 ? 4 : n >= 1000 ? 3 : n >= 200 ? 2 : 1;
  return Math.min(5, base + ((l.rating ?? 0) >= 4.5 ? 1 : 0));
}

/** 장소 응답 여러 개 (검색어 종류와 함께) → Place 목록 (중복 제거). */
export function parseSerpPlaces(results: Array<{ kind: PlaceKind; body: SerpMapsResponse }>, city: string): Place[] {
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const { kind: fallback, body } of results) {
    for (const l of body.local_results ?? []) {
      const lat = l.gps_coordinates?.latitude;
      const lng = l.gps_coordinates?.longitude;
      const id = l.place_id ?? l.data_id ?? l.title;
      if (!l.title || lat == null || lng == null || !id || seen.has(id)) continue;
      seen.add(id);
      const kind = kindOf(l, fallback);
      out.push({
        id: `serp-${id}`.slice(0, 80),
        name: l.title,
        kind,
        area: areaOf(l.address, city),
        lat,
        lng,
        durationMin: STAY_MIN[kind],
        cost: COST_KRW[kind],
        popularity: popularityOf(l),
        emoji: EMOJI[kind],
        hours: hoursOf(l),
        note: l.description ?? l.type,
        rating: l.rating,
        address: l.address,
        phone: l.phone,
        website: l.website,
        photoUrl: l.thumbnail,
      });
    }
  }
  return out;
}

/** 주소에서 동네 이름 한 토막 (없으면 도시 이름). */
function areaOf(address: string | undefined, city: string): string {
  if (!address) return city;
  const parts = address.split(/[,，]\s*|\s+/).filter((p) => /[가-힣A-Za-z]/.test(p) && !/\d/.test(p));
  return parts.find((p) => p !== city && /(구|동|정|초|마을|ward|district|區|町)$/i.test(p)) ?? parts[0] ?? city;
}

/** 장소들의 가운데 (목록에 없는 도시의 시내 중심 대신 쓴다). */
export function centerOf(places: Array<{ lat: number; lng: number }>): { lat: number; lng: number } | null {
  if (!places.length) return null;
  const lats = places.map((p) => p.lat).sort((a, b) => a - b);
  const lngs = places.map((p) => p.lng).sort((a, b) => a - b);
  const mid = (xs: number[]) => xs[Math.floor(xs.length / 2)];
  return { lat: mid(lats), lng: mid(lngs) };
}

/** 실제 장소로 바뀐 도시 정보: 시내 중심을 실제 장소 가운데로 (예시 도시 정보는 그대로). */
export function withCenter(info: CityInfo, center: { lat: number; lng: number } | null | undefined): CityInfo {
  return center ? { ...info, center } : info;
}

// ───────────────────────── 대중교통 (engine=google_maps_directions) ─────────────────────────

export interface SerpStop {
  name?: string;
  time?: string;
}
export interface SerpTrip {
  travel_mode?: string;
  title?: string;
  distance?: number;
  duration?: number;
  start_stop?: SerpStop;
  end_stop?: SerpStop;
  stops?: SerpStop[];
  service_run_by?: { name?: string };
  details?: Array<{ title?: string }>;
  icon?: string;
}
export interface SerpDirection {
  travel_mode?: string;
  via?: string;
  duration?: number;
  distance?: number;
  cost?: number;
  currency?: string;
  trips?: SerpTrip[];
}
export interface SerpDirectionsResponse {
  directions?: SerpDirection[];
  error?: string;
}

export function serpTransitParams(from: { lat: number; lng: number }, to: { lat: number; lng: number }, departAt?: string): Record<string, string> {
  const t = departAt ? Math.floor(Date.parse(departAt) / 1000) : NaN;
  return {
    engine: 'google_maps_directions',
    start_coords: `${from.lat},${from.lng}`,
    end_coords: `${to.lat},${to.lng}`,
    travel_mode: '3',
    hl: 'ko',
    ...(Number.isFinite(t) ? { time: `depart_at:${t}` } : {}),
  };
}

/** 탈것 종류: 노선 이름·운영사·아이콘으로 짐작한다. */
function vehicleOf(t: SerpTrip): TransitMode {
  const s = `${t.title ?? ''} ${t.service_run_by?.name ?? ''} ${t.icon ?? ''} ${t.travel_mode ?? ''}`.toLowerCase();
  if (/walk|도보|걷/.test(s)) return 'walk';
  if (/tram|트램|노면|light rail|monorail|모노레일/.test(s)) return 'tram';
  if (/bus|버스/.test(s)) return 'bus';
  if (/subway|metro|지하철|메트로|線|선$|line \d|호선|mrt|mtr/.test(s)) return 'subway';
  if (/train|rail|jr|기차|열차|철도|shinkansen|신칸센|express/.test(s)) return 'train';
  return 'subway';
}

/** 대중교통 길찾기 응답 → TransitPlan. toKrw: 현지 통화 → 원. */
export function parseSerpTransit(r: SerpDirectionsResponse, from: { name: string }, to: { name: string }, toKrw: (amount: number, currency: string) => number = (a) => a): TransitPlan | null {
  const dirs = (r.directions ?? []).filter((d) => /transit|대중교통/i.test(d.travel_mode ?? '') && d.trips?.length);
  const routes = dirs.map((d): TransitRoute => {
    const legs: TransitLeg[] = [];
    let prev = from.name;
    for (const t of d.trips ?? []) {
      const min = Math.max(1, Math.round((t.duration ?? 0) / 60));
      const mode = vehicleOf(t);
      if (mode === 'walk' || !t.start_stop) {
        const last = legs[legs.length - 1];
        if (last?.mode === 'walk') {
          last.minutes += min;
          last.meters = (last.meters ?? 0) + (t.distance ?? 0);
        } else legs.push({ mode: 'walk', from: prev, to: '', minutes: min, meters: t.distance, note: t.details?.[0]?.title });
        continue;
      }
      const arr = t.end_stop?.name ?? '';
      legs.push({
        mode,
        line: [t.title, t.service_run_by?.name].filter(Boolean).join(' · '),
        from: t.start_stop.name ?? '',
        to: arr,
        minutes: min,
        stops: t.stops ? t.stops.length + 1 : undefined,
        note: t.start_stop.time ? `${t.start_stop.time} 출발` : undefined,
      });
      prev = arr;
    }
    legs.forEach((l, i) => {
      if (l.mode === 'walk' && !l.to) l.to = legs[i + 1]?.from ?? to.name;
    });
    const rides = legs.filter((l) => l.mode !== 'walk');
    const lastRide = rides[rides.length - 1];
    return {
      title: rides.map((l) => l.line || l.mode).join(' → ') || '걸어가기',
      minutes: Math.round((d.duration ?? legs.reduce((a, l) => a + l.minutes * 60, 0)) / 60),
      fare: d.cost ? Math.round(toKrw(d.cost, d.currency ?? 'KRW')) : 0,
      transfers: Math.max(0, rides.length - 1),
      legs,
      ...(lastRide ? { exit: `${lastRide.to}에서 '${to.name}' 방향 출구 안내판을 따라 나가요` } : {}),
    };
  });
  if (!routes.length) return null;
  return {
    source: 'google',
    best: routes[0],
    alternatives: routes.slice(1, 3),
    notice: 'Google 지도 대중교통 경로예요. 출구 번호는 Google이 주지 않아 역 안내판을 확인해 주세요.',
  };
}
