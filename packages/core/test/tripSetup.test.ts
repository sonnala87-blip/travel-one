/** 새 여행 만들기, 여행·일정 편집. */
import { describe, expect, it } from 'vitest';
import { TripLedger, TripSetupError, buildTrip, isIsoDate, sampleFxRates, splitBudget, tripDayCount, tripPhase } from '../src/index.js';

const base = { destinations: ['JP'], startDate: '2027-03-01', endDate: '2027-03-04', userId: 'u1', totalBudget: 1_500_000 };

describe('새 여행 만들기', () => {
  it('여행지·날짜·동행자·예산으로 여행과 예산을 만든다', () => {
    const { trip, budget } = buildTrip({ ...base, myName: '손', companions: ['민지', ' ', '준호'] });
    expect(trip).toMatchObject({ name: '일본 3박 4일', baseCurrency: 'KRW', startDate: '2027-03-01', days: 4, utcOffsetMinutes: 540, localCurrencies: ['JPY'], foreignFeeRates: { default: 0.0125 } });
    expect(trip.members).toEqual([
      { id: 'u1', name: '손' },
      { id: 'u1-m1', name: '민지' },
      { id: 'u1-m2', name: '준호' },
    ]);
    expect(budget.reserve).toBe(150_000);
    expect(Object.values(budget.categories).reduce((a, b) => a + b, 0)).toBe(1_350_000);
    expect(budget.defaultDaily).toBeGreaterThan(0);
  });

  it('여러 나라, 국내 여행은 해외 수수료 없음, 당일치기 이름', () => {
    expect(buildTrip({ ...base, destinations: ['FR', 'IT'] }).trip).toMatchObject({ name: '프랑스·이탈리아 3박 4일', utcOffsetMinutes: 60, localCurrencies: ['EUR'] });
    const kr = buildTrip({ ...base, destinations: ['KR'], endDate: '2027-03-01' }).trip;
    expect(kr).toMatchObject({ name: '국내 1일', localCurrencies: [], foreignFeeRates: { default: 0 } });
  });

  it('잘못된 입력은 알아듣기 쉬운 오류', () => {
    expect(() => buildTrip({ ...base, destinations: [] })).toThrow(TripSetupError);
    expect(() => buildTrip({ ...base, endDate: '2027-02-28' })).toThrow('출발일보다');
    expect(() => buildTrip({ ...base, startDate: '2027-02-30' })).toThrow('날짜');
    expect(() => buildTrip({ ...base, endDate: '2027-07-01' })).toThrow('90일');
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(tripDayCount('2027-12-30', '2028-01-02')).toBe(4);
  });

  it('예산 나누기는 합이 맞는다', () => {
    const c = splitBudget(1_234_567);
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(1_234_567);
  });

  it('여행 전·중·후 (현지 날짜 기준)', () => {
    const t = { startDate: '2027-03-01', days: 4, utcOffsetMinutes: 540 };
    expect(tripPhase(t, '2027-02-26T12:00:00+09:00')).toEqual({ phase: 'before', daysUntil: 3, day: 0 });
    // 한국 시각 3/1 00:30 = UTC 2/28 15:30 → 현지(도쿄)도 3/1
    expect(tripPhase(t, '2027-02-28T15:30:00Z')).toMatchObject({ phase: 'during', day: 0 });
    expect(tripPhase(t, '2027-03-04T23:00:00+09:00')).toMatchObject({ phase: 'during', day: 3 });
    expect(tripPhase(t, '2027-03-05T09:00:00+09:00').phase).toBe('after');
  });

  it('예시 환율은 원 이외 기준 통화도 계산한다', () => {
    expect(sampleFxRates().rate('JPY', 'KRW')).toBe(9);
    expect(sampleFxRates('USD').rate('KRW', 'USD')).toBeCloseTo(1 / 1380);
  });
});

describe('여행·일정 편집', () => {
  const make = () => {
    const { trip, budget } = buildTrip({ ...base, companions: ['민지'] });
    return new TripLedger({ trip, budget, userId: 'u1', fx: sampleFxRates(), now: () => '2027-03-02T12:00:00+09:00' });
  };

  it('일정 추가·수정·삭제가 예상 지출에 반영된다', () => {
    const l = make();
    const before = l.summary().essentialUpcoming;
    const it1 = l.addItineraryItem({ day: 3, title: '스카이트리', category: '관광', estimatedCost: 30_000 });
    expect(l.summary().essentialUpcoming).toBe(before + 30_000);
    l.updateItineraryItem(it1.id, { estimatedCost: 20_000, day: 99 });
    expect(l.itinerary[0]).toMatchObject({ estimatedCost: 20_000, day: 3 });
    expect(() => l.addItineraryItem({ day: 0, title: ' ', category: '관광', estimatedCost: 0 })).toThrow();
    l.removeItineraryItem(it1.id);
    expect(l.itinerary).toEqual([]);
  });

  it('기간을 줄이면 넘치는 일정은 마지막 날로, 동행자 추가·이름 바꾸기·빼기', () => {
    const l = make();
    l.addItineraryItem({ day: 3, title: '마지막 날 쇼핑', category: '쇼핑', estimatedCost: 10_000 });
    l.updateTrip({ days: 2, name: '짧은 일본' });
    expect(l.itinerary[0].day).toBe(1);
    expect(l.trip.name).toBe('짧은 일본');
    const m = l.addMember('준호');
    expect(l.trip.members.map((x) => x.name)).toEqual(['나', '민지', '준호']);
    l.renameMember(m.id, '준호형');
    expect(l.trip.members[2].name).toBe('준호형');
    expect(() => l.removeMember('u1')).toThrow();
    l.removeMember(m.id);
    expect(l.trip.members).toHaveLength(2);
  });

  it('결제에 쓰인 동행자는 뺄 수 없다', () => {
    const l = make();
    const minji = l.trip.members[1].id;
    l.ingest({ source: 'manual', kind: 'purchase', merchantName: '라멘', amount: 2000, currency: 'JPY', occurredAt: '2027-03-02T12:00:00+09:00', payerId: minji, shared: true });
    expect(() => l.removeMember(minji)).toThrow('뺄 수 없어요');
  });
});
