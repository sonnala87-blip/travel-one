/** 홈 추천: 여행지에 맞는 상품을 먼저, 광고 표시. */
import { describe, expect, it } from 'vitest';
import { SAMPLE_OFFERS, buildTrip, recommend } from '../src/index.js';

describe('홈 추천', () => {
  it('같은 도시 → 같은 나라 → 다른 여행지 순으로 고른다', () => {
    const { trip } = buildTrip({ startDate: '2027-03-01', endDate: '2027-03-05', userId: 'u1', totalBudget: 0, stops: [{ country: 'JP', city: '도쿄', nights: 2 }, { country: 'JP', city: '교토' }] });
    const r = recommend(trip, { limit: 5 });
    expect(r[0].city).toBe('도쿄');
    expect(r[1].city).toBe('교토');
    expect(r.slice(0, 5).filter((x) => x.country === 'JP').length).toBe(5);
    expect(r[0].reason).toContain('도쿄');
  });

  it('여행이 없거나 맞는 상품이 없으면 다른 여행지 아이디어를 보여 준다', () => {
    const r = recommend(null, { limit: 3 });
    expect(r).toHaveLength(3);
    expect(r.every((x) => x.kind === 'destination' || x.kind === 'package')).toBe(true);
    expect(r[0].reason).toBe('다음 여행 아이디어');
  });

  it('예시 상품은 모두 광고로 표시된다', () => {
    expect(SAMPLE_OFFERS.every((o) => o.sponsored && o.sponsor)).toBe(true);
    expect(new Set(SAMPLE_OFFERS.map((o) => o.id)).size).toBe(SAMPLE_OFFERS.length);
  });
});
