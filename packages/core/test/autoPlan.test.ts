/** 자동 여행 추천: 입력 → 항공편 → 호텔 → 코스(최적 경로·맛집·추가 정보) → 일정. */
import { describe, expect, it } from 'vitest';
import {
  AutoPlanError,
  CITY_PLACES,
  buildCourses,
  cityInfoFor,
  courseItinerary,
  minutesOf,
  optimizeRoute,
  placesFor,
  planBudget,
  routeLength,
  searchFlights,
  searchHotels,
  suggestCourses,
  validatePlanRequest,
  type FlightOffer,
  type PlanRequest,
} from '../src/index.js';

const osaka: PlanRequest = { country: 'JP', city: '오사카', startDate: '2027-01-10', endDate: '2027-01-13', travelers: 2, budget: 3_000_000 };

describe('입력 검사', () => {
  it('잘못된 입력은 이유와 함께 거절한다', () => {
    expect(() => validatePlanRequest({ ...osaka, country: 'XX' })).toThrow(AutoPlanError);
    expect(() => validatePlanRequest({ ...osaka, endDate: '2027-01-10' })).toThrow('다음 날');
    expect(() => validatePlanRequest({ ...osaka, travelers: 0 })).toThrow('인원');
    expect(() => validatePlanRequest({ ...osaka, budget: 0 })).toThrow('예산');
    expect(validatePlanRequest(osaka)).toEqual({ days: 4, nights: 3 });
  });
});

describe('항공편', () => {
  it('왕복 항공편을 찾아 추천·최저가를 표시하고 인원수만큼 합계를 낸다', async () => {
    const list = await searchFlights(osaka);
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(list[0].tags).toContain('추천');
    const cheapest = list.reduce((a, b) => (b.pricePerPerson < a.pricePerPerson ? b : a));
    expect(cheapest.tags).toContain('최저가');
    for (const f of list) {
      expect(f.totalPrice).toBe(f.pricePerPerson * 2);
      expect(f.outbound.departAt.startsWith('2027-01-10')).toBe(true);
      expect(f.inbound.departAt.startsWith('2027-01-13')).toBe(true);
      expect(f.outbound.to).toBe('KIX');
    }
  });

  it('같은 입력이면 같은 결과 (예시 데이터)', async () => {
    expect(await searchFlights(osaka)).toEqual(await searchFlights(osaka));
  });
});

describe('호텔', () => {
  it('고른 항공편의 도착일~귀국일로 찾고, 2명당 1실로 계산하며 예산에 맞는지 표시한다', async () => {
    const [f] = await searchFlights({ ...osaka, travelers: 3 });
    const list = await searchHotels({ ...osaka, travelers: 3 }, f);
    expect(list.length).toBeGreaterThan(3);
    for (const h of list) {
      expect(h.checkIn).toBe(f.outbound.arriveAt.slice(0, 10));
      expect(h.checkOut).toBe(f.inbound.departAt.slice(0, 10));
      expect(h.rooms).toBe(2);
      expect(h.totalPrice).toBe(h.nightlyRate * h.nights * 2);
      expect(typeof h.fitsBudget).toBe('boolean');
    }
    expect(list[0].tags).toContain('추천');
  });

  it('예산이 넉넉하지 않으면 예산에 맞는 호텔을 먼저 추천한다', async () => {
    const tight = { ...osaka, budget: 1_200_000 };
    const [f] = await searchFlights(tight);
    const list = await searchHotels(tight, f);
    if (list.some((h) => h.fitsBudget)) expect(list[0].fitsBudget).toBe(true);
  });
});

describe('경로 최적화', () => {
  it('2-opt 결과가 입력 순서보다 길지 않다', () => {
    const start = { lat: 0, lng: 0 };
    const pts = [
      { lat: 0, lng: 0.05 },
      { lat: 0.05, lng: 0 },
      { lat: 0, lng: 0.01 },
      { lat: 0.05, lng: 0.05 },
      { lat: 0.01, lng: 0 },
    ];
    const r = optimizeRoute(start, pts);
    expect(r).toHaveLength(pts.length);
    expect(routeLength(start, r)).toBeLessThanOrEqual(routeLength(start, pts) + 1e-9);
    // 사각형 둘레를 따라 도는 순서가 최적
    expect(routeLength(start, r)).toBeCloseTo(routeLength(start, [pts[2], pts[0], pts[3], pts[1], pts[4]]), 6);
  });
});

describe('코스', () => {
  const setup = async (req: PlanRequest = osaka) => {
    const flights = await searchFlights(req);
    const f = flights.find((x) => minutesOf(x.outbound.arriveAt) < 13 * 60) ?? (flights[0] as FlightOffer);
    const hotels = await searchHotels(req, f);
    return { f, h: hotels[0], courses: await suggestCourses(req, f, hotels[0]) };
  };

  it('테마가 다른 코스를 여러 개 만든다', async () => {
    const { courses } = await setup();
    expect(courses.length).toBeGreaterThanOrEqual(2);
    expect(new Set(courses.map((c) => c.theme)).size).toBe(courses.length);
    for (const c of courses) {
      expect(c.days).toHaveLength(4);
      expect(c.highlights.length).toBeGreaterThan(0);
      expect(c.tips.some((t) => t.includes('플러그') || t.includes('V'))).toBe(true);
      expect(c.totalCost).toBe(c.perPersonCost * 2);
    }
  });

  it('하루 일정은 시간 순이고, 같은 장소를 두 번 가지 않으며, 점심·저녁 맛집을 넣는다', async () => {
    const { courses } = await setup();
    for (const c of courses) {
      const ids = c.days.flatMap((d) => d.stops.map((s) => s.placeId));
      expect(new Set(ids).size).toBe(ids.length);
      for (const d of c.days) for (let i = 1; i < d.stops.length; i++) expect(d.stops[i].start >= d.stops[i - 1].end).toBe(true);
      // 하루 종일 있는 날에는 점심·저녁이 들어간다 (테마파크처럼 긴 곳은 현장에서 해결하므로 빠질 수 있다)
      expect(c.days.slice(1, 3).some((d) => d.stops.some((s) => s.meal === 'lunch') && d.stops.some((s) => s.meal === 'dinner'))).toBe(true);
      expect(c.restaurants.length).toBeGreaterThan(0);
      expect(c.restaurants.filter((r) => r.meal !== 'snack').every((r) => r.rating != null)).toBe(true);
    }
  });

  it('도착 전에는 일정을 넣지 않고, 귀국편 2시간 전까지 공항에 가도록 끝낸다', async () => {
    const { f, courses } = await setup();
    const info = cityInfoFor('JP', '오사카');
    const arrive = minutesOf(f.outbound.arriveAt);
    const leave = minutesOf(f.inbound.departAt);
    for (const c of courses) {
      const first = c.days[0].stops[0];
      if (first) expect(Number(first.start.slice(0, 2)) * 60 + Number(first.start.slice(3))).toBeGreaterThan(arrive);
      const lastDay = c.days[3];
      const lastStop = lastDay.stops[lastDay.stops.length - 1];
      if (lastStop) {
        const end = Number(lastStop.end.slice(0, 2)) * 60 + Number(lastStop.end.slice(3));
        expect(end + (lastDay.backToHotel?.minutes ?? 0)).toBeLessThanOrEqual(leave - 120 - info.airportTransferMin + 15);
      }
    }
  });

  it('여유 코스는 대표 명소 코스보다 하루에 덜 다닌다', async () => {
    const { courses } = await setup();
    const classic = courses.find((c) => c.theme === 'classic')!;
    const relaxed = courses.find((c) => c.theme === 'relaxed')!;
    const count = (c: typeof classic) => c.days.flatMap((d) => d.stops.filter((s) => !s.meal)).length;
    expect(count(relaxed)).toBeLessThan(count(classic));
  });

  it('예시 데이터가 없는 도시도 가상 장소로 코스를 만든다', async () => {
    const req = { ...osaka, country: 'ES', city: '세비야' };
    expect(CITY_PLACES['세비야']).toBeUndefined();
    const { courses } = await setup(req);
    expect(courses.length).toBeGreaterThan(0);
    expect(courses[0].days.some((d) => d.stops.length > 0)).toBe(true);
  });

  it('같은 장소 목록이면 중복 코스는 뺀다', async () => {
    const { f, h } = await setup();
    const few = placesFor('JP', '오사카').filter((p) => p.kind === 'food' || p.id === 'osa-castle');
    const list = buildCourses(osaka, f, h, few, cityInfoFor('JP', '오사카'));
    const keys = list.map((c) => c.days.map((d) => d.stops.map((s) => s.placeId).join()).join('|'));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('예산과 일정', () => {
  it('항공 + 숙박 + 현지 경비를 예산과 비교한다', async () => {
    const [f] = await searchFlights(osaka);
    const [h] = await searchHotels(osaka, f);
    const [c] = await suggestCourses(osaka, f, h);
    const b = planBudget(osaka, f, h, c);
    expect(b.total).toBe(f.totalPrice + h.totalPrice + c.totalCost);
    expect(b.remaining).toBe(3_000_000 - b.total);
    expect(b.fits).toBe(b.remaining >= 0);
  });

  it('고른 코스를 1인 비용의 일정 항목으로 바꾼다 (항공·체크인·코스·귀국)', async () => {
    const [f] = await searchFlights(osaka);
    const [h] = await searchHotels(osaka, f);
    const [c] = await suggestCourses(osaka, f, h);
    const items = courseItinerary(osaka, f, h, c);
    expect(items[0]).toMatchObject({ day: 0, category: '교통', estimatedCost: f.pricePerPerson, transport: '항공' });
    expect(items[1]).toMatchObject({ category: '숙박', estimatedCost: Math.round(h.totalPrice / 2) });
    expect(items[items.length - 1].title).toContain('귀국');
    expect(items.length).toBe(3 + c.days.reduce((a, d) => a + d.stops.length, 0));
    for (const i of items) {
      expect(i.day).toBeGreaterThanOrEqual(0);
      expect(i.day).toBeLessThan(4);
      if (i.time) expect(i.time).toMatch(/^\d{2}:\d{2}$/);
    }
  });
});
