import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const get = (app: ReturnType<typeof buildApp>, url: string, auth = true) => app.inject({ method: 'GET', url, headers: auth ? { authorization: 'Bearer dev-me' } : {} });

const seg = (from: string, to: string, dep: string, arr: string, airline: string, no: string) => ({
  departure_airport: { id: from, time: dep },
  arrival_airport: { id: to, time: arr },
  duration: 120,
  airline,
  flight_number: no,
  travel_class: 'Economy',
});

/** 엔진별 가짜 SerpApi 응답. 부른 주소를 모은다. */
function fakeSerp() {
  const calls: URL[] = [];
  const fetch = (async (url: string) => {
    const u = new URL(url);
    calls.push(u);
    const engine = u.searchParams.get('engine');
    let body: unknown = {};
    if (engine === 'google_flights' && !u.searchParams.get('departure_token'))
      body = {
        best_flights: [
          { flights: [seg('ICN', 'KIX', '2026-12-10 09:05', '2026-12-10 11:05', '제주항공', '7C 1302')], total_duration: 120, price: 620000, departure_token: 'tok1' },
          { flights: [seg('ICN', 'KIX', '2026-12-10 14:00', '2026-12-10 16:00', '대한항공', 'KE 723')], total_duration: 120, price: 880000, departure_token: 'tok2' },
        ],
      };
    else if (engine === 'google_flights')
      body = {
        best_flights: [
          { flights: [seg('KIX', 'ICN', '2026-12-13 12:00', '2026-12-13 14:00', '대한항공', 'KE 724')], total_duration: 120, price: 880000 },
          { flights: [seg('KIX', 'ICN', '2026-12-13 19:00', '2026-12-13 21:00', '제주항공', '7C 1303')], total_duration: 120, price: 620000 },
        ],
      };
    else if (engine === 'google_hotels')
      body = {
        properties: [
          { name: '호텔 난바', gps_coordinates: { latitude: 34.665, longitude: 135.501 }, rate_per_night: { extracted_lowest: 123456 }, extracted_hotel_class: 4, overall_rating: 4.3, reviews: 1500, amenities: ['Free breakfast', 'Free Wi-Fi', 'Free cancellation'] },
          { name: '가격 없는 호텔', gps_coordinates: { latitude: 34.6, longitude: 135.5 } },
        ],
      };
    else if (engine === 'google_maps') {
      const q = u.searchParams.get('q') ?? '';
      const kind = q.includes('맛집') ? 'f' : q.includes('카페') ? 'c' : 's';
      body = {
        local_results: Array.from({ length: 3 }, (_, i) => ({
          title: `${kind}${i}`,
          place_id: `${kind}${i}`,
          gps_coordinates: { latitude: 34.68 + i * 0.01, longitude: 135.5 + i * 0.01 },
          rating: 4.5,
          reviews: 6000,
          type: kind === 's' ? (i === 0 ? '시장' : '관광 명소') : kind === 'f' ? '라멘 전문점' : '카페',
          address: '일본 오사카부 오사카시 주오구 1-2',
        })),
      };
    } else if (engine === 'google_maps_directions')
      body = {
        directions: [
          {
            travel_mode: 'Transit',
            duration: 1500,
            cost: 240,
            currency: 'JPY',
            trips: [
              { travel_mode: 'Walking', title: 'Walk', duration: 300, distance: 350 },
              { travel_mode: 'Transit', title: '미도스지선', duration: 900, start_stop: { name: '난바', time: '10:00' }, end_stop: { name: '우메다' }, stops: [{ name: '신사이바시' }, { name: '혼마치' }], service_run_by: { name: 'Osaka Metro' } },
              { travel_mode: 'Walking', title: 'Walk', duration: 300, distance: 300 },
            ],
          },
        ],
      };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

const flightQ = 'country=JP&city=%EC%98%A4%EC%82%AC%EC%B9%B4&startDate=2026-12-10&endDate=2026-12-13&travelers=2&budget=3000000';

describe('실제 검색 (SerpApi)', () => {
  it('키가 없으면 501, 상태는 live=false (앱은 예시 데이터를 쓴다)', async () => {
    const app = buildApp({ serpApiKey: '' });
    expect((await get(app, `/api/v1/search/flights?${flightQ}`)).statusCode).toBe(501);
    expect((await get(app, '/api/v1/search/status')).json().live).toBe(false);
  });

  it('항공: 왕복 가격·가는 편과 같은 항공사의 돌아오는 편을 붙이고, 같은 검색은 저장해 다시 쓴다', async () => {
    const { calls, fetch } = fakeSerp();
    const app = buildApp({ serpApiKey: 'k', fetch });
    const r = await get(app, `/api/v1/search/flights?${flightQ}`);
    expect(r.statusCode).toBe(200);
    const [first] = r.json().items;
    expect(first).toMatchObject({ airline: '제주항공', totalPrice: 620000, pricePerPerson: 310000, provider: 'Google 항공권' });
    expect(first.outbound).toMatchObject({ from: 'ICN', to: 'KIX', departAt: '2026-12-10T09:05', flightNo: '7C1302', stops: 0 });
    expect(first.inbound.flightNo).toBe('7C1303');
    expect(calls[0].searchParams.get('arrival_id')).toBe('KIX');
    expect(calls[0].searchParams.get('currency')).toBe('KRW');
    expect(calls[0].searchParams.get('api_key')).toBe('k');
    expect(calls[1].searchParams.get('departure_token')).toBe('tok1');
    await get(app, `/api/v1/search/flights?${flightQ}`);
    expect(calls.length).toBe(2);
    // 로그인해야 부를 수 있다
    expect((await get(app, `/api/v1/search/flights?${flightQ}`, false)).statusCode).toBe(401);
  });

  it('호텔·장소: 가격 없는 호텔은 빼고, 장소는 관광지·맛집·카페로 나눈다', async () => {
    const { fetch } = fakeSerp();
    const app = buildApp({ serpApiKey: 'k', fetch });
    const h = await get(app, '/api/v1/search/hotels?country=JP&city=%EC%98%A4%EC%82%AC%EC%B9%B4&checkIn=2026-12-10&checkOut=2026-12-13&travelers=2&rooms=1');
    expect(h.statusCode).toBe(200);
    const hotels = h.json().items;
    expect(hotels).toHaveLength(1);
    expect(hotels[0]).toMatchObject({ name: '호텔 난바', nightlyRate: 123500, nights: 3, totalPrice: 370500, stars: 4, rating: 8.6, freeCancel: true });
    expect(hotels[0].amenities).toEqual(expect.arrayContaining(['조식', '와이파이']));

    const p = await get(app, '/api/v1/search/places?country=JP&city=%EC%98%A4%EC%82%AC%EC%B9%B4');
    expect(p.statusCode).toBe(200);
    const { places, center } = p.json();
    expect(places).toHaveLength(9);
    const kinds = places.map((x: { kind: string }) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(['market', 'sight', 'food', 'cafe']));
    expect(places[0].address).toContain('오사카');
    expect(center.lat).toBeCloseTo(34.69, 1);
  });

  it('대중교통: Google Routes 키가 없으면 SerpApi 길찾기로 경로를 준다', async () => {
    const { fetch } = fakeSerp();
    const app = buildApp({ serpApiKey: 'k', googleMapsKey: '', fetch });
    const r = await get(app, '/api/v1/transit?fromLat=34.66&fromLng=135.50&fromName=%EB%82%9C%EB%B0%94&toLat=34.70&toLng=135.49&toName=%EC%9A%B0%EB%A9%94%EB%8B%A4');
    expect(r.statusCode).toBe(200);
    const plan = r.json();
    expect(plan.source).toBe('google');
    expect(plan.best.minutes).toBe(25);
    expect(plan.best.fare).toBeGreaterThan(0);
    expect(plan.best.legs.map((l: { mode: string }) => l.mode)).toEqual(['walk', 'subway', 'walk']);
    expect(plan.best.legs[1]).toMatchObject({ from: '난바', to: '우메다', stops: 3 });
  });

  it('하루 한도를 넘으면 429 (캐시된 검색은 계속 된다)', async () => {
    const { fetch } = fakeSerp();
    const app = buildApp({ serpApiKey: 'k', fetch, serpDailyLimit: 2 });
    expect((await get(app, `/api/v1/search/flights?${flightQ}`)).statusCode).toBe(200);
    expect((await get(app, `/api/v1/search/flights?${flightQ}`)).statusCode).toBe(200);
    expect((await get(app, '/api/v1/search/hotels?country=JP&city=%EC%98%A4%EC%82%AC%EC%B9%B4&checkIn=2026-12-10&checkOut=2026-12-13')).statusCode).toBe(429);
    expect((await get(app, '/api/v1/search/status')).json()).toMatchObject({ live: true, used: 2, limit: 2 });
  });
});
