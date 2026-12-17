import { describe, expect, it } from 'vitest';
import { buildCourse, cityInfoFor, courseItinerary, dayWindows, domesticTransport, isDomesticGround, ownHotel, type PlanRequest } from '../src/index.js';

const req: PlanRequest = { country: 'KR', city: '부산', startDate: '2027-01-10', endDate: '2027-01-12', travelers: 2, budget: 1_000_000 };

describe('국내 이동 수단', () => {
  it('제주만 항공편, 나머지 국내는 이동 수단으로 고른다', () => {
    expect(isDomesticGround(req)).toBe(true);
    expect(isDomesticGround({ country: 'KR', city: '제주' })).toBe(false);
    expect(isDomesticGround({ country: 'JP', city: '도쿄' })).toBe(false);
  });

  it('부산은 SRT·KTX·새마을·고속버스·자차·이동 필요 없음', () => {
    const list = domesticTransport(req);
    expect(list.map((f) => f.mode)).toEqual(['SRT', 'KTX', '새마을', '고속버스', '자차', 'none']);
    const car = list.find((f) => f.mode === '자차')!;
    expect(car.totalPrice).toBe(160_000); // 차 한 대 왕복, 인원과 무관
    const ktx = list.find((f) => f.mode === 'KTX')!;
    expect(ktx.totalPrice).toBe(59_800 * 2 * 2);
    expect(list.some((f) => f.tags.includes('최저가'))).toBe(true);
  });

  it('서울은 도보도 고를 수 있다', () => {
    expect(domesticTransport({ ...req, city: '서울' }).map((f) => f.mode)).toContain('도보');
  });

  it('일정에 항공·공항 대신 그 이동 수단이 들어가고, 필요 없음이면 이동 일정이 없다', () => {
    const info = cityInfoFor('KR', '부산');
    const hotel = ownHotel(req, info);
    const [ktx] = domesticTransport(req).filter((f) => f.mode === 'KTX');
    const w = dayWindows(req, ktx, info);
    expect(w[0].note).toContain('KTX');
    const course = buildCourse('classic', req, ktx, hotel, [], info);
    const items = courseItinerary(req, ktx, { ...hotel, checkIn: req.startDate } as never, course);
    expect(items.filter((i) => i.category === '교통').every((i) => i.transport === 'KTX')).toBe(true);
    const none = domesticTransport(req).find((f) => f.mode === 'none')!;
    const items2 = courseItinerary(req, none, { ...hotel, checkIn: req.startDate } as never, buildCourse('classic', req, none, hotel, [], info));
    expect(items2.some((i) => i.category === '교통' && /서울/.test(i.title))).toBe(false);
  });
});

import { MockPlaceProvider, buildCourses as build, isClosedAt, minutesOf as mins } from '../src/index.js';
describe('앱이 짜는 코스에는 이용 불가가 없다', () => {
  for (const [country, city] of [['KR', '서울'], ['KR', '부산'], ['JP', '오사카'], ['CH', '인터라켄'], ['FR', '파리']] as const) {
    it(`${city}: 모든 장소가 영업시간 안`, async () => {
      const r: PlanRequest = { country, city, startDate: '2027-01-10', endDate: '2027-01-14', travelers: 2, budget: 3_000_000 };
      const info = cityInfoFor(country, city);
      const places = await new MockPlaceProvider().searchPlaces(r);
      const f = country === 'KR' ? domesticTransport(r)[1] : (await import('../src/index.js')).ownFlight(r, info);
      const hotel = ownHotel(r, info);
      for (const c of build(r, f, hotel, places, info)) {
        for (const d of c.days)
          for (const st of d.stops) {
            const start = mins(`2027-01-10T${st.start}`);
            expect(isClosedAt(st.hours, start, 60), `${c.title} ${d.day}일차 ${st.start} ${st.name} (${st.hours})`).toBe(false);
          }
      }
    });
  }
});

import { classifyCourses } from '../src/index.js';
describe('코스 등급은 비용이 실제로 다르다', () => {
  it('같은 테마의 저가형 < 균형형 < 고급형, 차이가 뚜렷하다', async () => {
    const r: PlanRequest = { country: 'KR', city: '서울', startDate: '2027-01-10', endDate: '2027-01-13', travelers: 2, budget: 2_000_000 };
    const info = cityInfoFor('KR', '서울');
    const places = await new MockPlaceProvider().searchPlaces(r);
    const list = build(r, domesticTransport(r).at(-1)!, ownHotel(r, info), places, info);
    for (const th of new Set(list.map((c) => c.theme))) {
      const cost = (st: string) => list.find((c) => c.theme === th && c.style === st)!.perPersonCost;
      expect(cost('budget')).toBeLessThan(cost('balanced') * 0.85);
      expect(cost('premium')).toBeGreaterThan(cost('balanced') * 1.5);
    }
    const tiers = classifyCourses(list);
    for (const t of tiers) expect(t.tier).toBe(t.item.style);
  });
});

import { editCourseStop } from '../src/index.js';
describe('코스 카드 순서 옮기기', () => {
  it('아래로 옮기면 순서가 바뀌고 시간을 다시 매긴다', async () => {
    const r: PlanRequest = { country: 'KR', city: '서울', startDate: '2027-01-10', endDate: '2027-01-13', travelers: 2, budget: 2_000_000 };
    const info = cityInfoFor('KR', '서울');
    const hotel = ownHotel(r, info);
    const c = build(r, domesticTransport(r).at(-1)!, hotel, await new MockPlaceProvider().searchPlaces(r), info)[0];
    const d = c.days.find((x) => x.stops.length >= 2)!;
    const [a, b] = d.stops;
    const moved = editCourseStop(c, d.day, 0, { type: 'move', dir: 1 }, { hotel, info, travelers: 2 });
    const nd = moved.days.find((x) => x.day === d.day)!;
    expect(nd.stops[0].name).toBe(b.name);
    expect(nd.stops[1].name).toBe(a.name);
    expect(nd.stops[0].start).toBe(a.start);
    expect(nd.stops[1].start > nd.stops[0].end).toBe(true);
  });
});
