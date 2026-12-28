/** 항공·호텔·코스 저가형·균형형·고급형 분류와 정렬, 실시간 날씨 변환. */
import { describe, expect, it } from 'vitest';
import {
  classifyCourses,
  classifyFlights,
  classifyHotels,
  courseSortValue,
  departComfort,
  filterSort,
  flightSortValue,
  forecastReaches,
  hotelSortValue,
  parseForecast,
  parseGeocode,
  returnComfort,
  searchFlights,
  searchHotels,
  suggestCourses,
  tripForecast,
  weatherLabel,
  type PlanRequest,
} from '../src/index.js';

const osaka: PlanRequest = { country: 'JP', city: '오사카', startDate: '2027-01-10', endDate: '2027-01-13', travelers: 2, budget: 3_000_000 };

describe('plan tiers', () => {
  it('splits flights into thirds and weighs price with time of day and stops', async () => {
    const flights = await searchFlights(osaka);
    const t = classifyFlights(flights);
    expect(t).toHaveLength(flights.length);
    const count = (k: string) => t.filter((x) => x.tier === k).length;
    expect(count('budget')).toBeGreaterThan(0);
    expect(count('balanced')).toBeGreaterThan(0);
    expect(count('premium')).toBeGreaterThan(0);
    // 가장 싼 편은 고급형이 아니다
    const cheapest = t.reduce((a, b) => (b.item.pricePerPerson < a.item.pricePerPerson ? b : a));
    expect(cheapest.tier).not.toBe('premium');
    expect(cheapest.reasons).toContain('최저가');
    // 추천순(받은 순서)을 기억한다
    expect(t.map((x) => x.rank)).toEqual(flights.map((_, i) => i));
  });

  it('treats same-priced flights differently by departure time and direct flight', async () => {
    const [base] = await searchFlights(osaka);
    const mk = (id: string, dep: string, stops: number) => ({ ...base, id, tags: [], outbound: { ...base.outbound, departAt: `2027-01-10T${dep}`, stops }, inbound: { ...base.inbound, stops } });
    const t = classifyFlights([mk('red-eye', '02:10', 1), mk('mid', '19:00', 0), mk('day', '10:00', 0)]);
    expect(t.map((x) => x.tier)).toEqual(['budget', 'balanced', 'premium']);
    expect(departComfort('2027-01-10T10:00')).toBeGreaterThan(departComfort('2027-01-10T02:00'));
    expect(returnComfort('2027-01-13T18:00')).toBeGreaterThan(returnComfort('2027-01-13T07:00'));
  });

  it('puts everything in balanced when the list is all alike', async () => {
    const [f] = await searchFlights(osaka);
    expect(classifyFlights([f]).map((x) => x.tier)).toEqual(['balanced']);
    expect(classifyFlights([f, { ...f, id: 'b' }]).map((x) => x.tier)).toEqual(['balanced', 'balanced']);
  });

  it('classifies hotels by price, stars, location and rating', async () => {
    const flights = await searchFlights(osaka);
    const hotels = await searchHotels(osaka, flights[0]);
    const t = classifyHotels(hotels);
    const priciest = t.reduce((a, b) => (b.item.nightlyRate > a.item.nightlyRate ? b : a));
    expect(priciest.tier).not.toBe('budget');
    expect(t.every((x) => !x.item.stars || x.reasons.some((r) => r.endsWith('성급')))).toBe(true);
  });

  it('classifies courses and sorts ascending or descending within a tier', async () => {
    const flights = await searchFlights(osaka);
    const hotels = await searchHotels(osaka, flights[0]);
    const courses = await suggestCourses(osaka, flights[0], hotels[0]);
    const t = classifyCourses(courses);
    expect(new Set(t.map((x) => x.tier)).size).toBe(courses.length >= 3 ? 3 : new Set(t.map((x) => x.tier)).size);
    const asc = filterSort(t, 'all', 'price', 'asc', courseSortValue).map((x) => x.item.perPersonCost);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    const desc = filterSort(t, 'all', 'price', 'desc', courseSortValue).map((x) => x.item.perPersonCost);
    expect(desc).toEqual([...asc].reverse());
  });

  it('filters by tier and keeps the recommended order for rec sort', async () => {
    const flights = await searchFlights(osaka);
    const t = classifyFlights(flights);
    const budget = filterSort(t, 'budget', 'rec', 'asc', flightSortValue);
    expect(budget.every((x) => x.tier === 'budget')).toBe(true);
    expect(budget.map((x) => x.rank)).toEqual([...budget.map((x) => x.rank)].sort((a, b) => a - b));
    const rev = filterSort(t, 'all', 'rec', 'desc', flightSortValue).map((x) => x.rank);
    expect(rev).toEqual(flights.map((_, i) => i).reverse());
    const hotels = classifyHotels(await searchHotels(osaka, flights[0]));
    const near = filterSort(hotels, 'all', 'time', 'asc', hotelSortValue).map((x) => x.item.distanceKm);
    expect(near).toEqual([...near].sort((a, b) => a - b));
  });
});

describe('live weather', () => {
  const sample = {
    current: { temperature_2m: 7.6, weather_code: 3 },
    daily: {
      time: ['2026-12-03', '2026-12-04', '2026-12-05'],
      weather_code: [3, 61, 0],
      temperature_2m_max: [10.2, 8.4, 12.9],
      temperature_2m_min: [3.1, 4.6, 2.2],
      precipitation_probability_max: [10, 80, null],
    },
  };

  it('parses an Open-Meteo forecast', () => {
    const w = parseForecast(sample, '2026-12-03T10:00:00Z')!;
    expect(w.temp).toBe(8);
    expect(w.days).toHaveLength(3);
    expect(w.days[1]).toEqual({ date: '2026-12-04', max: 8, min: 5, code: 61, rain: 80 });
    expect(w.days[2].rain).toBeUndefined();
    expect(parseForecast({})).toBeNull();
    expect(weatherLabel(61).text).toBe('비');
    expect(weatherLabel(0).emoji).toBe('☀️');
  });

  it('keeps only the trip days and knows when the forecast reaches the trip', () => {
    const w = parseForecast(sample)!;
    expect(tripForecast(w, '2026-12-04', 3).map((d) => d.date)).toEqual(['2026-12-04', '2026-12-05']);
    expect(forecastReaches('2026-12-10', '2026-12-03')).toBe(true);
    expect(forecastReaches('2027-01-10', '2026-12-03')).toBe(false);
    expect(parseGeocode({ results: [{ latitude: 35.1, longitude: 129.0 }] })).toEqual({ lat: 35.1, lng: 129.0 });
    expect(parseGeocode({})).toBeNull();
  });
});
