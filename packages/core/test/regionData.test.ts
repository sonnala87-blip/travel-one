import { describe, expect, it } from 'vitest';
import { DESTINATIONS, HOURS_UNKNOWN, checkedCities, courseItinerary, isClosedOn, minutesOf, monthRange, offSeason, offSeasonFor, stopAlternatives, placeDataLevel, placesFor, regionFor, searchHotels, seasonInfo, skippedTransport, suggestCourses, ownHotel, cityInfoFor, haversineKm, type PlanRequest } from '../src/index';

const jeju = (startDate: string, endDate: string): PlanRequest => ({ country: 'KR', city: '제주', startDate, endDate, travelers: 2, budget: 1_500_000 });

describe('조사한 지역 데이터', () => {
  it('모든 지역의 좌표가 중심 근처이고 id가 겹치지 않는다', () => {
    for (const country of ['KR', 'JP', 'TW', 'TH', 'VN'])
      for (const city of checkedCities(country)) {
        const r = regionFor(country, city)!;
        expect(new Set(r.places.map((p) => p.id)).size).toBe(r.places.length);
        for (const p of [...r.places, ...r.hotels]) expect(haversineKm(p, r.center), `${city} ${p.name}`).toBeLessThan(120);
      }
  });

  it('가격을 모르는 고급 숙소를 싼 값으로 넣지 않는다', async () => {
    const req: PlanRequest = { country: 'JP', city: '교토', startDate: '2027-01-26', endDate: '2027-01-28', travelers: 2, budget: 3_000_000 };
    const hs = await searchHotels(req, skippedTransport(req));
    const rate = (n: string) => hs.find((h) => h.name.includes(n))!;
    expect(rate('하얏트 리젠시').nightlyRate).toBeGreaterThan(rate('포털 호텔').nightlyRate);
    expect(rate('하얏트 리젠시').priceEstimated).toBe(true);
  });

  it('반나절 넘게 걸리는 대표 명소는 온종일 있는 날에 넣는다', async () => {
    for (const [country, city, name] of [['VN', '다낭', '바나힐'], ['JP', '오사카', '유니버설 스튜디오 재팬'], ['CH', '인터라켄', '융프라우요흐']]) {
      const req: PlanRequest = { country, city, startDate: '2027-04-13', endDate: '2027-04-16', travelers: 2, budget: 3_000_000 };
      const f = skippedTransport(req);
      const c = (await suggestCourses(req, f, (await searchHotels(req, f))[0])).find((x) => x.theme === 'classic')!;
      expect(c.days.slice(1, -1).some((d) => d.stops.some((s) => s.name.includes(name))), city).toBe(true);
    }
  });

  it('도시 목록의 모든 도시에 조사 자료가 있고, 운영 시간을 모르면 추정 시간을 내보이지 않는다', async () => {
    for (const d of DESTINATIONS) for (const c of d.cities) expect(placeDataLevel(d.code, c.name), `${d.code} ${c.name}`).toBe('checked');
    const req: PlanRequest = { country: 'FR', city: '파리', startDate: '2027-07-13', endDate: '2027-07-16', travelers: 2, budget: 5_000_000 };
    const f = skippedTransport(req);
    const byId = new Map(placesFor('FR', '파리').map((p) => [p.id, p]));
    let seen = 0;
    for (const c of await suggestCourses(req, f, (await searchHotels(req, f))[0]))
      for (const s of c.days.flatMap((d) => d.stops)) {
        const p = byId.get(s.placeId ?? '');
        if (!p?.hoursGuess) continue;
        seen++;
        expect(s.hours).toBe(HOURS_UNKNOWN);
      }
    expect(seen).toBeGreaterThan(0);
  });

  it('조사한 국내 도시는 모두 목록에서 고를 수 있다', () => {
    const cities = DESTINATIONS.find((d) => d.code === 'KR')!.cities.map((c) => c.name);
    for (const c of checkedCities('KR')) expect(cities).toContain(c);
  });

  it('국내 도시마다 겨울·여름 2박 코스에 빈 날과 쉬는 곳이 없다', async () => {
    for (const city of checkedCities('KR'))
      for (const [a, b] of [['2027-01-26', '2027-01-28'], ['2027-08-06', '2027-08-08']]) {
        const req: PlanRequest = { country: 'KR', city, startDate: a, endDate: b, travelers: 2, budget: 1_000_000 };
        const f = skippedTransport(req);
        const byId = new Map(placesFor('KR', city).map((p) => [p.id, p]));
        for (const c of await suggestCourses(req, f, (await searchHotels(req, f))[0]))
          for (const d of c.days) {
            expect(d.stops.length, `${city} ${d.date}`).toBeGreaterThan(0);
            for (const s of d.stops) if (byId.has(s.placeId ?? '')) expect(isClosedOn(byId.get(s.placeId!)!, d.date), `${city} ${d.date} ${s.name}`).toBe(false);
          }
      }
  }, 60_000);

  it('조사한 도시와 예시 도시를 구분하고, 가상 장소 이름에는 예시라고 적는다', () => {
    expect(placeDataLevel('KR', '제주')).toBe('checked');
    expect(placeDataLevel('KR', '없는도시')).toBe('made-up');
    expect(placesFor('KR', '제주').some((p) => p.name === '성산일출봉')).toBe(true);
    expect(placesFor('KR', '없는도시').every((p) => p.name.endsWith('(예시)'))).toBe(true);
  });

  it('정기 휴무 요일과 매월 n째 요일을 안다', () => {
    expect(isClosedOn({ closedNth: [[1, 1]] }, '2027-01-04')).toBe(true); // 첫째 월요일
    expect(isClosedOn({ closedNth: [[1, 1]] }, '2027-01-11')).toBe(false);
    expect(isClosedOn({ closedNth: [[-1, 1]] }, '2027-01-25')).toBe(true); // 마지막 월요일
    expect(isClosedOn({ closedNth: [[-1, 1]] }, '2027-01-18')).toBe(false);
    expect(isClosedOn({ closedNth: [[2, 1, [3, 11]]] }, '2027-03-08')).toBe(true); // 3·11월만
    expect(isClosedOn({ closedNth: [[2, 1, [3, 11]]] }, '2027-04-12')).toBe(false);
    expect(isClosedOn({ closedNth: [[0, 1, [11, 12, 1, 2, 3]]] }, '2027-01-18')).toBe(true); // 겨울엔 매주
    const cave = regionFor('KR', '동해·삼척')!.places.find((p) => p.name === '환선굴')!; // 매월 18일
    expect(isClosedOn(cave, '2027-05-18')).toBe(true);
    expect(isClosedOn(cave, '2027-05-19')).toBe(false);
    expect(isClosedOn({ closedWeekdays: [1] }, '2027-01-11')).toBe(true);
    expect(isClosedOn({ closedDates: [['12-28', '01-01']] }, '2026-12-30')).toBe(true);
    expect(isClosedOn({ closedDates: [['12-28', '01-01']] }, '2027-01-02')).toBe(false);
  });

  it('코스에는 그날 쉬는 곳·마감이 지난 곳이 없다', async () => {
    for (const [a, b] of [['2027-01-03', '2027-01-07'], ['2027-08-06', '2027-08-10']]) {
      const req = jeju(a, b);
      const f = skippedTransport(req);
      const byId = new Map(placesFor('KR', '제주').map((p) => [p.id, p]));
      for (const h of await searchHotels(req, f))
        for (const c of await suggestCourses(req, f, h))
          for (const d of c.days)
            for (const s of d.stops) {
              const p = byId.get(s.placeId ?? '');
              if (!p) continue;
              expect(isClosedOn(p, d.date), `${d.date} ${p.name}`).toBe(false);
              if (p.lastEntry) expect(s.start <= p.lastEntry, `${p.name} ${s.start}`).toBe(true);
              if (p.breakTime) {
                const [x, y] = p.breakTime.split('~');
                expect(s.end <= x || s.start >= y, `${p.name} ${s.start}~${s.end}`).toBe(true);
              }
            }
    }
  });

  it('제철이 아닌 곳은 넣지 않고, 여행 날 열리는 축제는 넣는다', async () => {
    const summer = jeju('2027-08-06', '2027-08-09');
    const h = ownHotel(summer, cityInfoFor('KR', '제주'));
    const names = (await suggestCourses(summer, skippedTransport(summer), h)).flatMap((c) => c.days.flatMap((d) => d.stops.map((s) => s.name)));
    expect(names).not.toContain('카멜리아힐');

    const ny = jeju('2026-12-31', '2027-01-02');
    const seongsan = (await searchHotels(ny, skippedTransport(ny))).find((x) => x.area === '성산')!;
    const c = (await suggestCourses(ny, skippedTransport(ny), seongsan))[0];
    expect(c.days[0].stops.find((s) => s.name === '성산일출봉')?.note).toContain('성산일출축제');
    expect(c.why?.join(' ')).toContain('성산일출축제');
    expect(seasonInfo(ny)?.crowd).toBe('peak');
    expect(seasonInfo(jeju('2027-02-10', '2027-02-12'))?.crowd).toBe('low');
  });

  it('숙소는 실제 이름이고, 가격이 언제 확인한 것인지 붙어 있다', async () => {
    const req = jeju('2027-01-09', '2027-01-12');
    const list = await searchHotels(req, skippedTransport(req));
    expect(list.some((h) => h.name === '제주신라호텔')).toBe(true);
    expect(list.every((h) => h.priceBasis)).toBe(true);
  });
});

describe('항공권·교통편 없이 넘어가기', () => {
  for (const city of ['제주', '부산'])
    it(`${city}: 0원이고 일정에 교통편이 들어가지 않으며 낮 도착·저녁 출발로 짠다`, async () => {
      const req = { ...jeju('2027-01-09', '2027-01-12'), city };
      const f = skippedTransport(req);
      expect(f.totalPrice).toBe(0);
      const h = (await searchHotels(req, f))[0];
      expect(h.nights).toBe(3);
      const c = (await suggestCourses(req, f, h))[0];
      const items = courseItinerary(req, f, h, c);
      expect(items.some((i) => i.category === '교통')).toBe(false);
      const first = c.days[0].stops[0];
      expect(Number(first.start.slice(0, 2)) * 60 + Number(first.start.slice(3))).toBeGreaterThanOrEqual(minutesOf(f.outbound.arriveAt));
      const last = c.days[3].stops.at(-1);
      if (last) expect(last.end <= '18:00').toBe(true);
    });
});

describe('철이 안 맞는 볼거리', () => {
  const course = async (country: string, city: string, startDate: string, endDate: string) => {
    const req: PlanRequest = { country, city, startDate, endDate, travelers: 2, budget: 5_000_000 };
    const f = skippedTransport(req);
    return suggestCourses(req, f, (await searchHotels(req, f))[0]);
  };

  it('달을 이어서 읽는다', () => {
    expect(monthRange([3, 4, 11])).toBe('3~4월·11월');
    expect(monthRange([11, 12, 1, 2])).toBe('11~2월');
    expect(monthRange([5])).toBe('5월');
  });

  it('12월 삼척 코스에는 장미공원이 없고, 이유와 겨울에 갈 수 있는 대안이 있다', async () => {
    for (const c of await course('KR', '동해·삼척', '2026-12-28', '2026-12-31')) {
      expect(c.days.flatMap((d) => d.stops).some((x) => x.name === '삼척장미공원')).toBe(false);
      const pick = c.offSeason?.find((x) => x.name === '삼척장미공원');
      expect(pick?.text).toBe('장미 시기는 5~6월이에요');
      expect(pick?.instead.length).toBeGreaterThan(0);
    }
    expect((await course('KR', '동해·삼척', '2027-05-20', '2027-05-23'))[0].offSeason?.some((x) => x.name === '삼척장미공원') ?? false).toBe(false);
  });

  it('철을 안 타는 구경거리가 있는 곳은 남기고 제철이 아니라고 알린다', () => {
    const ueno = placesFor('JP', '도쿄').find((p) => p.name === '우에노 공원')!;
    expect(offSeason(ueno, '2026-12-28')).toEqual({ skip: false, text: '벚꽃 시기는 3~4월이에요' });
    expect(offSeason(ueno, '2027-04-01')).toBeUndefined();
    const maya = placesFor('TH', '끄라비').find((p) => p.name === '피피섬 마야베이')!;
    expect(offSeason(maya, '2027-08-10')).toEqual({ skip: true, text: '8~9월에는 쉬어요' });
    const falls = placesFor('CH', '인터라켄').find((p) => p.name === '트뤼멜바흐 폭포')!;
    expect(offSeason(falls, '2026-12-28')?.text).toBe('12월에는 쉬어요. 4~10월에 열어요');
  });

  it('이미 짠 일정도 알려 주고, 일정에 있는 곳은 대안으로 다시 권하지 않는다', () => {
    const first = offSeasonFor('KR', '동해·삼척', '삼척장미공원', '2026-12-29')!;
    expect(first.instead.length).toBe(2);
    expect(offSeasonFor('KR', '동해·삼척', '삼척장미공원', '2026-12-29', [first.instead[0]])!.instead).not.toContain(first.instead[0]);
    expect(offSeasonFor('KR', '동해·삼척', '삼척장미공원', '2027-05-20')).toBeUndefined();
  });

  it('모든 도시, 열두 달: 볼 수 없는 곳이 코스·대안·바꿀 곳에 없고 도착한 날부터 빈 날이 없다', async () => {
    const bad: string[] = [];
    for (const d of DESTINATIONS)
      for (const { name } of d.cities) {
        const places = placesFor(d.code, name);
        const byId = new Map(places.map((p) => [p.id, p]));
        for (let m = 1; m <= 12; m++) {
          const mm = String(m).padStart(2, '0');
          const cs = await course(d.code, name, `2027-${mm}-12`, `2027-${mm}-15`);
          for (const c of cs.slice(0, 3)) {
            for (const day of c.days) {
              for (const st of day.stops) {
                const p = byId.get(st.placeId ?? '');
                const off = p && offSeason(p, day.date);
                if (off?.skip) bad.push(`${name} ${m}월 ${p!.name}`);
                if (off && !off.skip && st.offSeason !== off.text) bad.push(`${name} ${m}월 ${p!.name} 안내 없음`);
              }
              if (day.stops[0] && stopAlternatives(c, day.day, 0, places).some((p) => offSeason(p, day.date)?.skip)) bad.push(`${name} ${m}월 바꿀 곳`);
            }
            for (const x of c.offSeason ?? []) {
              if (!x.instead.length) bad.push(`${name} ${m}월 ${x.name} 대안 없음`);
              if (x.instead.some((q) => offSeason(byId.get(q.placeId)!, `2027-${mm}-13`))) bad.push(`${name} ${m}월 대안도 철이 안 맞음`);
            }
            if (c.days.slice(1, -1).some((x) => !x.stops.length)) bad.push(`${name} ${m}월 빈 날 (${c.theme})`);
          }
        }
      }
    expect(bad).toEqual([]);
  }, 60_000);
});
