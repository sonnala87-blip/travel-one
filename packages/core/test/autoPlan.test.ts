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
  regionFor,
  planBudget,
  routeLength,
  searchFlights,
  searchHotels,
  suggestCourses,
  validatePlanRequest,
  stopAlternatives,
  routeSteps,
  bearingName,
  editCourseStop,
  directionsUrl,
  mapUrl,
  streetViewUrl,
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
    // 테마마다 가성비·기본·프리미엄 세 가지
    expect(new Set(courses.map((c) => `${c.theme}-${c.style}`)).size).toBe(courses.length);
    expect(new Set(courses.map((c) => c.theme)).size).toBe(courses.length / 3);
    for (const c of courses) {
      expect(c.days).toHaveLength(4);
      expect(c.highlights.length).toBeGreaterThan(0);
      expect(c.tips.some((t) => t.title.includes('플러그'))).toBe(true);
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
      // 실제 맛집만 목록에 넣는다 ('근처 식당'은 빼고)
      expect(c.restaurants.every((r) => r.placeId && !r.placeId.startsWith('generic-'))).toBe(true);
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
    const keys = list.map((c) => `${c.style}:${c.days.map((d) => d.stops.map((s) => s.placeId).join()).join('|')}`);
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

describe('장소 상세', () => {
  // 아직 조사하지 않은 도시 (예시 데이터)
  const tokyo: PlanRequest = { ...osaka, city: '도쿄' };
  it('코스 장소마다 좌표·주소가 있고, 연락처와 메뉴는 조사한 자료에 있는 것만 보여 준다', async () => {
    const [f] = await searchFlights(tokyo);
    const [h] = await searchHotels(tokyo, f);
    const [c] = await suggestCourses(tokyo, f, h);
    const checked = new Map(regionFor('JP', '도쿄')!.places.map((p) => [p.id, p]));
    const stops = c.days.flatMap((d) => d.stops).filter((s) => !s.placeId?.startsWith('generic-'));
    expect(stops.length).toBeGreaterThan(0);
    for (const s of stops) {
      const p = checked.get(s.placeId!)!;
      expect(Number.isFinite(s.lat) && Number.isFinite(s.lng)).toBe(true);
      // 번지를 모르면 동네 수준의 주소를 넣고 대략이라고 알린다
      expect(s.address).toBe(p.address ?? `일본 도쿄도 ${p.area} 일대`);
      if (!p.address) expect(s.approximateAddress).toBe(true);
      // 지어내지 않는다
      expect(s.phone).toBe(p.phone);
      expect(s.menu).toBeUndefined();
      expect(s.email).toBeUndefined();
    }
  });

  it('여행 정보는 제목·설명과 열어 볼 링크를 준다', async () => {
    const [f] = await searchFlights(osaka);
    const [h] = await searchHotels(osaka, f);
    const [c] = await suggestCourses(osaka, f, h);
    const airport = c.tips.find((t) => t.title.includes('공항'))!;
    expect(airport.links?.[0].url).toContain('/maps/dir/');
    expect(c.tips.every((t) => t.icon && t.title && t.text)).toBe(true);
  });

  it('지도·거리뷰·길찾기 링크는 키 없이 여는 Google 지도 주소', () => {
    const a = { lat: 34.6873, lng: 135.5262 };
    const b = { lat: 34.6687, lng: 135.5013 };
    expect(mapUrl('오사카성 오사카')).toBe('https://www.google.com/maps/search/?api=1&query=%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1%20%EC%98%A4%EC%82%AC%EC%B9%B4');
    expect(streetViewUrl(a)).toBe('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=34.687300,135.526200');
    expect(directionsUrl(a, b, '도보')).toBe('https://www.google.com/maps/dir/?api=1&origin=34.687300%2C135.526200&destination=34.668700%2C135.501300&travelmode=walking');
    expect(directionsUrl(a, b, '대중교통')).toContain('travelmode=transit');
    expect(directionsUrl(a, b, '택시')).toContain('travelmode=driving');
  });
});

describe('코스 고치기', () => {
  const setup = async () => {
    const [flight] = await searchFlights(osaka);
    const [hotel] = await searchHotels(osaka, flight);
    const [course] = await suggestCourses(osaka, flight, hotel);
    const places = placesFor(osaka.country, osaka.city);
    const ctx = { hotel, info: cityInfoFor(osaka.country, osaka.city), travelers: osaka.travelers };
    const d = course.days.find((x) => x.stops.length >= 2)!;
    return { course, places, ctx, d };
  };

  it('다른 곳 후보는 같은 종류(식사↔식사, 명소↔명소)이고 코스에 없는 곳', async () => {
    const { course, places, d } = await setup();
    const i = d.stops.findIndex((s) => !s.meal);
    const alts = stopAlternatives(course, d.day, i, places);
    expect(alts.length).toBeGreaterThan(0);
    const used = new Set(course.days.flatMap((x) => x.stops.map((s) => s.placeId)));
    for (const p of alts) {
      expect(used.has(p.id)).toBe(false);
      expect(p.kind).not.toBe('food');
    }
    const m = d.stops.findIndex((s) => s.meal);
    if (m >= 0) for (const p of stopAlternatives(course, d.day, m, places)) expect(['food', 'cafe']).toContain(p.kind);
  });

  it('바꾸기·직접 넣기·지우기 후 길과 합계를 다시 계산한다', async () => {
    const { course, places, ctx, d } = await setup();
    const i = d.stops.findIndex((s) => !s.meal);
    const alt = stopAlternatives(course, d.day, i, places)[0];
    const r = editCourseStop(course, d.day, i, { type: 'replace', place: alt }, ctx);
    const nd = r.days.find((x) => x.day === d.day)!;
    expect(nd.stops[i].name).toBe(alt.name);
    expect(nd.stops[i].start).toBe(d.stops[i].start);
    expect(r.perPersonCost).toBe(r.days.reduce((a, x) => a + x.cost, 0));

    const c = editCourseStop(course, d.day, i, { type: 'custom', name: '친구 만나기', minutes: 90, cost: 20000 }, ctx);
    const cs = c.days.find((x) => x.day === d.day)!.stops[i];
    expect(cs).toMatchObject({ name: '친구 만나기', cost: 20000, note: '직접 넣음' });
    const hm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    expect(hm(cs.end) - hm(cs.start)).toBe(90);

    const del = editCourseStop(course, d.day, i, { type: 'delete' }, ctx);
    expect(del.days.find((x) => x.day === d.day)!.stops.length).toBe(d.stops.length - 1);
    expect(del.days.flatMap((x) => x.stops).some((s) => s.placeId === d.stops[i].placeId && s.start === d.stops[i].start)).toBe(false);
  });
});

describe('가는 방법 자세히', () => {
  it('방향과 이동 수단별 단계를 만든다 (노선·출구는 지어내지 않는다)', () => {
    const a = { name: 'A', lat: 35.0, lng: 139.0 };
    const b = { name: 'B', lat: 35.01, lng: 139.01 };
    expect(bearingName(a, b)).toBe('북동');
    const walk = routeSteps(a, b, { mode: '도보', minutes: 10, km: 0.8, cost: 0 });
    expect(walk.map((s) => s.title).join()).toMatch(/걸어서 약 10분/);
    const tr = routeSteps(a, b, { mode: '대중교통', minutes: 30, km: 9, cost: 2000 });
    expect(tr.length).toBe(5);
    expect(tr.some((s) => /한 번 갈아탈/.test(s.text))).toBe(true);
    expect(tr.some((s) => /길찾기/.test(s.text))).toBe(true);
    expect(routeSteps(a, b, { mode: '택시', minutes: 20, km: 15, cost: 9000 })[0].icon).toBe('🚕');
  });
});

describe('이미 예약한 항공·숙소 건너뛰기', () => {
  it('자리표시 항공·숙소로 코스 일정을 만들 수 있고 0원으로 들어간다', async () => {
    const { ownFlight, ownHotel, courseItinerary, suggestCourses, mockTravelProviders, cityInfoFor } = await import('../src/index.js');
    const req = { country: 'JP', city: '도쿄', startDate: '2027-01-10', endDate: '2027-01-13', travelers: 2, budget: 2_000_000 };
    const info = cityInfoFor('JP', '도쿄');
    const f = ownFlight(req, info, { departTime: '07:30' });
    const h = ownHotel(req, info, { name: '신주쿠 에어비앤비' });
    expect(f.outbound.departAt).toBe('2027-01-10T07:30');
    expect(h.nights).toBe(3);
    const courses = await suggestCourses(req, f, h, mockTravelProviders());
    const items = courseItinerary(req, f, h, courses[0]);
    expect(items.find((i) => i.transport === '항공')?.title).toBe(`이미 예약한 항공권 ICN→${info.airport}`);
    expect(items.find((i) => i.category === '숙박')).toMatchObject({ title: '신주쿠 에어비앤비 체크인 (3박)', estimatedCost: 0 });
  });
});

describe('예약 사이트 링크', () => {
  it('주소가 있으면 그것, 없으면 구글 검색', async () => {
    const { ownFlight, ownHotel, flightBookingUrl, hotelBookingUrl } = await import('../src/index.js');
    const req = { country: 'JP', city: '도쿄', startDate: '2027-01-10', endDate: '2027-01-13', travelers: 2, budget: 2_000_000 };
    const f = ownFlight(req, { airport: 'HND', flightMin: 140 });
    expect(flightBookingUrl(f)).toContain('google.com/travel/flights');
    expect(flightBookingUrl(f)).toContain(encodeURIComponent('2027-01-10'));
    const h = ownHotel(req, { center: { lat: 35.6, lng: 139.7 } }, { name: '호텔 A' });
    expect(hotelBookingUrl(h, '도쿄')).toContain('checkin=2027-01-10');
    expect(hotelBookingUrl({ ...h, bookingUrl: 'https://hotel.example/a' }, '도쿄')).toBe('https://hotel.example/a');
    expect(hotelBookingUrl({ ...h, bookingUrl: 'javascript:alert(1)' }, '도쿄')).toContain('google.com');
  });
});
