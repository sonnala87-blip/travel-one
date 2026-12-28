import { describe, expect, it } from 'vitest';
import { learnPreferences, rankCoursesByHistory, recordChanges, sampleTripRecord, searchFlights, searchHotels, suggestCourses, type TripRecord } from '../src/index';

const req = { country: 'JP', city: '오사카', startDate: '2027-03-10', endDate: '2027-03-13', travelers: 2, budget: 3_000_000 };

describe('지나간 여행 기록', () => {
  it('앱이 짜 준 일정과 비교해 뺀 곳·넣은 곳을 찾는다', () => {
    const ch = recordChanges(sampleTripRecord('2026-12-01T00:00:00Z'));
    expect(ch.removed).toEqual(['르타오 본점']);
    expect(ch.added).toEqual(['오르골당 본관']);
  });

  it('기록이 없으면 취향도 없다', () => {
    expect(learnPreferences([])).toBeNull();
    const c = [{ id: 'a', theme: 'classic' }] as never[];
    expect(rankCoursesByHistory(c, null)).toBe(c);
  });

  it('하루 일정이 적으면 여유 코스를 맨 앞으로', async () => {
    const r: TripRecord = { ...sampleTripRecord('2026-12-01T00:00:00Z'), final: [{ day: 0, title: '오사카성', category: '관광', estimatedCost: 0 }, { day: 1, title: '점심 · 쿠로몬 시장', category: '식비', estimatedCost: 0 }] };
    const p = learnPreferences([r])!;
    expect(p.theme).toBe('relaxed');
    const [flight] = await searchFlights(req);
    const [hotel] = await searchHotels(req, flight);
    const list = await suggestCourses(req, flight, hotel, undefined, [r]);
    expect(list[0].theme).toBe('relaxed');
    expect(list[0].recommended).toMatch(/지난 여행 1번/);
  });

  it('지난번에 뺀 장소는 코스에 다시 넣지 않는다', async () => {
    const [flight] = await searchFlights(req);
    const [hotel] = await searchHotels(req, flight);
    const base = await suggestCourses(req, flight, hotel);
    const name = base[0].days[1].stops.find((s) => !s.meal)!.name;
    const r: TripRecord = { tripId: 't', name: 'x', startDate: '2026-01-01', days: 3, archivedAt: '', planned: [{ day: 0, title: name, category: '관광', estimatedCost: 0 }], final: [{ day: 0, title: '다른 곳', category: '관광', estimatedCost: 0 }] };
    const list = await suggestCourses(req, flight, hotel, undefined, [r]);
    for (const c of list) for (const d of c.days) expect(d.stops.map((s) => s.name)).not.toContain(name);
  });
});
