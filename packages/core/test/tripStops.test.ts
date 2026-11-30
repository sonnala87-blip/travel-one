/** 나라 → 도시 선택, 경유지(여러 도시), 개인/전체 예산, 날짜·시간 순 일정. */
import { describe, expect, it } from 'vitest';
import { DESTINATIONS, TripLedger, buildTrip, layoutStops, personalShare, sampleFxRates, stopForDay, transferOnDay } from '../src/index.js';

const base = { startDate: '2027-03-01', endDate: '2027-03-06', userId: 'u1', totalBudget: 1_000_000 };

describe('도시·경유지', () => {
  it('모든 나라에 고를 수 있는 도시가 있다', () => {
    for (const d of DESTINATIONS) expect(d.cities.length).toBeGreaterThan(0);
  });

  it('도쿄 3박 → 오사카 나머지: 도착 일차와 박 수를 정하고 일정 뼈대를 만든다', () => {
    const { trip, itinerary } = buildTrip({ ...base, stops: [{ country: 'JP', city: '도쿄', nights: 3 }, { country: 'JP', city: '오사카' }] });
    expect(trip.name).toBe('도쿄·오사카 5박 6일');
    expect(trip.stops).toEqual([
      { id: 's1', country: 'JP', city: '도쿄', startDay: 0, nights: 3, utcOffsetMinutes: 540 },
      { id: 's2', country: 'JP', city: '오사카', startDay: 3, nights: 2, utcOffsetMinutes: 540 },
    ]);
    expect(stopForDay(trip, 2)?.city).toBe('도쿄');
    expect(stopForDay(trip, 3)?.city).toBe('오사카');
    expect(transferOnDay(trip, 3)?.map((s) => s.city)).toEqual(['도쿄', '오사카']);
    expect(itinerary.map((i) => [i.day, i.title])).toEqual([
      [0, '도쿄 도착'],
      [0, '도쿄 숙소 체크인 (3박)'],
      [3, '도쿄 → 오사카 이동'],
      [3, '오사카 숙소 체크인 (2박)'],
      [5, '오사카 출발 · 귀국'],
    ]);
    expect(itinerary.every((i) => i.estimatedCost === 0)).toBe(true);
  });

  it('나라를 넘는 경유지: 통화와 시간대를 도시에서 가져온다', () => {
    const { trip } = buildTrip({ ...base, stops: [{ country: 'FR', city: '파리', nights: 2 }, { country: 'IT', city: '로마', nights: 2 }, { country: 'GB', city: '런던' }] });
    expect(trip.localCurrencies).toEqual(['EUR', 'GBP']);
    expect(trip.utcOffsetMinutes).toBe(60);
    expect(trip.stops?.map((s) => [s.city, s.startDay, s.nights])).toEqual([
      ['파리', 0, 2],
      ['로마', 2, 2],
      ['런던', 4, 1],
    ]);
    const ca = buildTrip({ ...base, stops: [{ country: 'CA', city: '토론토' }] }).trip;
    expect(ca.utcOffsetMinutes).toBe(-300);
  });

  it('박 수가 맞지 않으면 알려 준다', () => {
    expect(() => buildTrip({ ...base, stops: [{ country: 'JP', city: '도쿄', nights: 5 }, { country: 'JP', city: '오사카' }] })).toThrow('마지막 도시');
    expect(() => buildTrip({ ...base, stops: [{ country: 'JP', city: '도쿄' }, { country: 'JP', city: '오사카' }] })).toThrow('1박 이상');
    expect(() => buildTrip({ ...base, stops: [{ country: 'JP', city: '도쿄', nights: 2 }, { country: 'JP', city: '오사카', nights: 2 }] })).toThrow('달라요');
    expect(() => buildTrip({ ...base, endDate: base.startDate, stops: [{ country: 'JP', city: '도쿄', nights: 1 }, { country: 'JP', city: '오사카' }] })).toThrow('당일');
    expect(() => buildTrip({ ...base, stops: [{ country: 'XX', city: '어딘가' }] })).toThrow('나라');
  });

  it('기간을 줄이면 경유지를 다시 배치하고 자리가 없는 도시는 뺀다', () => {
    expect(layoutStops([{ nights: 3 }, { nights: 2 }, { nights: 1 }], 4).map((s) => [s.startDay, s.nights])).toEqual([[0, 3]]);
    const { trip, budget, itinerary } = buildTrip({ ...base, stops: [{ country: 'JP', city: '도쿄', nights: 2 }, { country: 'JP', city: '교토', nights: 1 }, { country: 'JP', city: '오사카' }] });
    const l = new TripLedger({ trip, budget, itinerary, userId: 'u1', fx: sampleFxRates(), now: () => '2027-03-01T12:00:00+09:00' });
    l.updateTrip({ days: 4 });
    expect(l.trip.stops?.map((s) => [s.city, s.startDay, s.nights])).toEqual([
      ['도쿄', 0, 2],
      ['교토', 2, 1],
    ]);
  });
});

describe('개인 예산 / 전체 예산', () => {
  it('전체 예산이면 인원수로 나눠 내 몫을 정한다', () => {
    expect(personalShare(1_000_001, 'group', 3)).toBe(333_333);
    expect(personalShare(500_000, 'personal', 3)).toBe(500_000);
    const { budget } = buildTrip({ ...base, destinations: ['JP'], companions: ['민지', '준호'], totalBudget: 3_000_000, budgetMode: 'group' });
    expect(budget.total).toBe(1_000_000);
    expect(budget.reserve).toBe(100_000);
    expect(budget.entry).toEqual({ mode: 'group', amount: 3_000_000, members: 3 });
    const mine = buildTrip({ ...base, destinations: ['JP'], companions: ['민지'], totalBudget: 800_000 }).budget;
    expect(mine).toMatchObject({ total: 800_000, entry: { mode: 'personal', amount: 800_000, members: 2 } });
  });
});

describe('날짜·시간 순 일정', () => {
  it('시간·장소·이동 수단을 넣고 날짜 → 시간 순으로 정렬한다', () => {
    const { trip, budget, itinerary } = buildTrip({ ...base, stops: [{ country: 'JP', city: '도쿄', nights: 3 }, { country: 'JP', city: '오사카' }] });
    const l = new TripLedger({ trip, budget, itinerary, userId: 'u1', fx: sampleFxRates(), now: () => '2027-03-01T12:00:00+09:00' });
    const a = l.addItineraryItem({ day: 1, title: '츠키지 시장', category: '식비', estimatedCost: 30_000, time: '8:05', place: '츠키지', transport: '지하철' });
    const b = l.addItineraryItem({ day: 1, title: '아침 산책', category: '관광', estimatedCost: 0, time: '07:00' });
    const c = l.addItineraryItem({ day: 1, title: '저녁 자유', category: '식비', estimatedCost: 20_000 });
    expect(a).toMatchObject({ time: '08:05', place: '츠키지', transport: '지하철' });
    expect(l.timeline().filter((i) => i.day === 1).map((i) => i.id)).toEqual([b.id, a.id, c.id]);
    expect(() => l.addItineraryItem({ day: 1, title: 'x', category: '기타', estimatedCost: 0, time: '25:00' })).toThrow('09:30');
    l.updateItineraryItem(a.id, { time: '', place: '' });
    expect(l.itinerary.find((i) => i.id === a.id)).not.toHaveProperty('time');
    expect(l.itinerary.find((i) => i.id === a.id)).not.toHaveProperty('place');
    expect(l.itinerary.find((i) => i.id === a.id)?.transport).toBe('지하철');
    // 내보낸 상태에서 다시 불러와도 경유지·시간이 남는다
    const back = TripLedger.fromState(l.exportState(), { fx: sampleFxRates(), now: () => '2027-03-01T12:00:00+09:00' });
    expect(back.trip.stops?.length).toBe(2);
    expect(back.itinerary.find((i) => i.id === b.id)?.time).toBe('07:00');
  });
});
