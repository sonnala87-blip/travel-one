/**
 * 여행 계획용 검색: 서버가 실제 검색(SerpApi: 구글 항공권·호텔·지도)을 할 수 있으면 그걸 쓰고,
 * 로그인 전이거나 서버에 키가 없거나 실패하면 예시 데이터(mockTravelProviders)로 돌아간다.
 * 조사가 끝난 도시(regionData)의 장소는 항상 그 자료로 짠다: 휴무일·마감·계절까지 확인된 값이라 실시간 검색보다 낫다.
 * 키는 서버에만 있다. 앱에는 키가 없다.
 */
import {
  mockTravelProviders,
  regionFor,
  withCenter,
  type CityInfo,
  type FlightOffer,
  type HotelOffer,
  type HotelQuery,
  type Place,
  type PlanRequest,
  type TravelProviders,
} from '@travel-one/core';
import type { AuthClient } from './api';

/** live: 지금 실제 검색, checked: 조사해 둔 실제 자료, sample: 예시. */
export type DataSource = 'live' | 'checked' | 'sample';

const mock = mockTravelProviders();

/** 서버에 키가 없다고 한 번 들으면 이번 실행 동안은 다시 묻지 않는다. */
let serverOff = false;

/** 최근 검색 결과 (같은 조건 10분). */
const recent = new Map<string, { at: number; value: unknown }>();
const RECENT_MS = 10 * 60 * 1000;

export function liveTravelProviders(auth: AuthClient, signedIn: boolean, onSource?: (kind: 'flights' | 'hotels' | 'places', source: DataSource) => void): TravelProviders {
  /** 도시별 실제 장소 (장소·도시 정보가 같은 검색을 두 번 하지 않게). */
  const placeCache = new Map<string, Promise<{ places: Place[]; center: { lat: number; lng: number } | null } | null>>();

  async function tryServer<T>(path: string, params: Record<string, string | number | undefined>): Promise<T | null> {
    if (!signedIn || serverOff) return null;
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
    const key = `${path}?${q.toString()}`;
    // 같은 조건은 10분 동안 다시 묻지 않는다 (검색 횟수 아끼기 + 바로 보여 주기)
    const hit = recent.get(key);
    if (hit && Date.now() - hit.at < RECENT_MS) return hit.value as T;
    try {
      const v = await auth.request<T>('GET', `/search/${key}`);
      recent.set(key, { at: Date.now(), value: v });
      return v;
    } catch (e) {
      if ((e as { status?: number })?.status === 501) serverOff = true;
      return null;
    }
  }

  const livePlaces = (country: string, city: string) => {
    const k = `${country}:${city}`;
    if (!placeCache.has(k)) placeCache.set(k, tryServer<{ places: Place[]; center: { lat: number; lng: number } | null }>('places', { country, city }));
    return placeCache.get(k)!;
  };

  return {
    flights: {
      name: '실제 검색',
      async searchFlights(req: PlanRequest): Promise<FlightOffer[]> {
        const r = await tryServer<{ items: FlightOffer[] }>('flights', { ...req });
        onSource?.('flights', r?.items?.length ? 'live' : 'sample');
        return r?.items?.length ? r.items : mock.flights.searchFlights(req);
      },
    },
    hotels: {
      name: '실제 검색',
      async searchHotels(q: HotelQuery): Promise<HotelOffer[]> {
        // 목록에 없는 도시는 실제 장소의 가운데를 시내 중심으로 쓴다
        const center = (await placeCacheCenter(q.country, q.city)) ?? undefined;
        const r = await tryServer<{ items: HotelOffer[] }>('hotels', { ...q, centerLat: center?.lat, centerLng: center?.lng });
        if (r?.items?.length) {
          onSource?.('hotels', 'live');
          return r.items;
        }
        const list = await mock.hotels.searchHotels(q);
        onSource?.('hotels', list.some((h) => h.priceBasis) ? 'checked' : 'sample');
        return list;
      },
    },
    places: {
      name: '실제 검색',
      async searchPlaces(q: { country: string; city: string }): Promise<Place[]> {
        if (regionFor(q.country, q.city)) {
          onSource?.('places', 'checked');
          return mock.places.searchPlaces(q);
        }
        const r = await livePlaces(q.country, q.city);
        onSource?.('places', r?.places?.length ? 'live' : 'sample');
        return r?.places?.length ? r.places : mock.places.searchPlaces(q);
      },
      async cityInfo(q: { country: string; city: string }): Promise<CityInfo> {
        if (regionFor(q.country, q.city)) return mock.places.cityInfo(q);
        const [info, r] = await Promise.all([mock.places.cityInfo(q), livePlaces(q.country, q.city)]);
        // 예시 데이터에 있는 도시는 그대로, 없는 도시(가상 좌표)는 실제 장소 가운데로 옮긴다
        return info.airport === 'XXX' ? withCenter(info, r?.center) : info;
      },
    },
  };

  /** 이미 받아 둔 장소가 있을 때만 그 가운데 (호텔 검색 때문에 장소 검색을 새로 하지 않는다). */
  async function placeCacheCenter(country: string, city: string) {
    const p = placeCache.get(`${country}:${city}`);
    return p ? (await p)?.center ?? null : null;
  }
}
