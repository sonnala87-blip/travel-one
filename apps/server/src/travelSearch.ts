/**
 * 실제 항공·호텔·장소·대중교통 검색 (SerpApi: 구글 항공권·호텔·지도 검색 결과).
 *
 * - 키(SERPAPI_KEY)는 서버에만 둔다. 앱은 이 서버를 부르고, 키가 없거나 실패하면 예시 데이터를 쓴다.
 * - 무료 요금제는 한 달 250번이라 같은 검색은 12시간 동안 저장해 두고 다시 쓰고(캐시),
 *   하루에 부를 수 있는 횟수(SERPAPI_DAILY_LIMIT, 기본 40)를 넘으면 429로 막는다.
 * - 로그인한 사람만 부를 수 있다 (키 남용 방지, 서버 공통 로그인 검사).
 */
import type { FastifyInstance } from 'fastify';
import {
  SERP_PLACE_QUERIES,
  centerOf,
  cityInfoFor,
  parseSerpFlights,
  parseSerpHotels,
  parseSerpPlaces,
  parseSerpTransit,
  serpDepartureToken,
  serpFlightParams,
  serpHotelParams,
  serpPlaceParams,
  serpTransitParams,
  tripDayCount,
  validatePlanRequest,
  type PlanRequest,
  type SerpDirectionsResponse,
  type SerpFlightsResponse,
  type SerpHotelsResponse,
  type SerpMapsResponse,
  type TransitPlan,
} from '@travel-one/core';

export type Fail = (status: number, code: string, message: string) => never;

export interface SerpClientOptions {
  key: string;
  fetch?: typeof fetch;
  /** 하루 최대 호출 수 (캐시에서 꺼낸 것은 세지 않는다). */
  dailyLimit?: number;
  /** 같은 검색을 다시 쓰는 시간 (ms). */
  cacheMs?: number;
  now?: () => number;
}

export class SerpClient {
  private readonly cache = new Map<string, { at: number; body: unknown }>();
  private day = '';
  private used = 0;
  constructor(private readonly o: SerpClientOptions) {}

  get configured(): boolean {
    return !!this.o.key;
  }

  /** 오늘 쓴 횟수와 한도. */
  usage(): { used: number; limit: number } {
    this.rollDay();
    return { used: this.used, limit: this.o.dailyLimit ?? 40 };
  }

  private rollDay() {
    const d = new Date((this.o.now ?? Date.now)()).toISOString().slice(0, 10);
    if (d !== this.day) {
      this.day = d;
      this.used = 0;
    }
  }

  async search<T>(params: Record<string, string>, fail: Fail): Promise<T> {
    if (!this.o.key) fail(501, 'search_not_configured', '실제 검색 키가 설정되지 않았어요');
    const now = (this.o.now ?? Date.now)();
    const cacheKey = JSON.stringify(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
    const hit = this.cache.get(cacheKey);
    if (hit && now - hit.at < (this.o.cacheMs ?? 12 * 3600_000)) return hit.body as T;
    this.rollDay();
    const limit = this.o.dailyLimit ?? 40;
    if (this.used >= limit) fail(429, 'search_quota', `오늘 실제 검색 한도(${limit}번)를 다 썼어요. 내일 다시 시도해 주세요`);
    this.used++;
    const url = `https://serpapi.com/search.json?${new URLSearchParams({ ...params, api_key: this.o.key }).toString()}`;
    const res = await (this.o.fetch ?? fetch)(url).catch(() => null);
    if (!res) fail(502, 'search_unavailable', '검색 서비스에 연결하지 못했어요');
    const body = (await res!.json().catch(() => ({}))) as { error?: string };
    if (!res!.ok || body.error) {
      // 결과 없음은 빈 결과로 저장해 같은 검색을 또 쓰지 않는다
      if (/hasn't returned any results|no results/i.test(body.error ?? '')) {
        this.cache.set(cacheKey, { at: now, body: {} });
        return {} as T;
      }
      fail(502, 'search_failed', '검색 서비스가 답하지 않았어요');
    }
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(cacheKey, { at: now, body });
    return body as T;
  }
}

/** 대중교통 경로 (Google Routes 키가 없을 때 /transit이 쓴다). */
export async function serpTransit(
  serp: SerpClient,
  from: { lat: number; lng: number; name: string },
  to: { lat: number; lng: number; name: string },
  departAt: string | undefined,
  toKrw: (amount: number, currency: string) => number,
  fail: Fail,
): Promise<TransitPlan> {
  const body = await serp.search<SerpDirectionsResponse>(serpTransitParams(from, to, departAt), fail);
  const plan = parseSerpTransit(body, from, to, toKrw);
  if (!plan) fail(404, 'no_transit_route', '대중교통 경로를 찾지 못했어요');
  return plan!;
}

export function registerTravelSearch(app: FastifyInstance, serp: SerpClient, fail: Fail): void {
  const str = (q: Record<string, string | undefined>, k: string) => {
    const v = q[k]?.trim();
    if (!v) fail(400, 'bad_request', `${k}가 필요합니다`);
    return v!.slice(0, 80);
  };

  /** 실제 검색을 쓸 수 있는지 (앱이 '실제 데이터'·'예시' 표시를 고른다). 횟수를 쓰지 않는다. */
  app.get('/api/v1/search/status', async () => ({ live: serp.configured, provider: serp.configured ? 'Google (SerpApi)' : null, ...serp.usage() }));

  app.get('/api/v1/search/flights', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const plan: PlanRequest = {
      country: str(q, 'country'),
      city: str(q, 'city'),
      startDate: str(q, 'startDate'),
      endDate: str(q, 'endDate'),
      travelers: Number(q.travelers ?? 1),
      budget: Number(q.budget ?? 1),
      origin: /^[A-Z]{3}$/.test(q.origin ?? '') ? q.origin : undefined,
    };
    try {
      validatePlanRequest(plan);
    } catch (e) {
      fail(400, 'bad_request', (e as Error).message);
    }
    const airport = cityInfoFor(plan.country, plan.city).airport;
    if (!/^[A-Z]{3}$/.test(airport) || airport === 'XXX') fail(404, 'unknown_airport', '이 도시의 공항을 아직 몰라요');
    const outParams = serpFlightParams(plan, airport);
    const outbound = await serp.search<SerpFlightsResponse>(outParams, fail);
    const token = serpDepartureToken(outbound);
    const inbound = token ? await serp.search<SerpFlightsResponse>({ ...outParams, departure_token: token }, fail) : null;
    const items = parseSerpFlights(outbound, inbound, plan.travelers);
    if (!items.length) fail(404, 'no_flights', '항공편을 찾지 못했어요');
    return { items };
  });

  app.get('/api/v1/search/hotels', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const hq = {
      country: str(q, 'country'),
      city: str(q, 'city'),
      checkIn: str(q, 'checkIn'),
      checkOut: str(q, 'checkOut'),
      travelers: Math.min(9, Math.max(1, Number(q.travelers ?? 1) || 1)),
      rooms: Math.min(9, Math.max(1, Number(q.rooms ?? 1) || 1)),
    };
    const nights = Math.max(1, tripDayCount(hq.checkIn, hq.checkOut) - 1);
    const lat = Number(q.centerLat);
    const lng = Number(q.centerLng);
    const center = Number.isFinite(lat) && Number.isFinite(lng) && q.centerLat ? { lat, lng } : cityInfoFor(hq.country, hq.city).center;
    const body = await serp.search<SerpHotelsResponse>(serpHotelParams(hq), fail);
    const items = parseSerpHotels(body, hq, center, nights);
    if (!items.length) fail(404, 'no_hotels', '호텔을 찾지 못했어요');
    return { items };
  });

  app.get('/api/v1/search/places', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const country = str(q, 'country');
    const city = str(q, 'city');
    const info = cityInfoFor(country, city);
    // 예시 데이터에 있는 도시면 그 중심으로 지도를 맞추고, 없으면 검색어(도시 이름)에 맡긴다
    const center = info.airport !== 'XXX' ? info.center : undefined;
    const results = [];
    for (const pq of SERP_PLACE_QUERIES) results.push({ kind: pq.kind, body: await serp.search<SerpMapsResponse>(serpPlaceParams(pq.q(city), center), fail) });
    const places = parseSerpPlaces(results, city);
    if (places.length < 5) fail(404, 'no_places', '장소를 충분히 찾지 못했어요');
    return { places, center: centerOf(places) };
  });
}
