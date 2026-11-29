/** 날짜별 예산 달력. 모든 결제는 가상 이벤트다. */
import { describe, expect, it } from 'vitest';
import { JST, createTokyoLedger } from '../src/index.js';

describe('날짜별 예산 달력', () => {
  it('하루 예산·쓴 돈·남은 일정이 날짜마다 나오고, 따로 정한 예산은 되돌릴 수 있다', () => {
    const l = createTokyoLedger();
    const plan0 = l.dailyPlan();
    expect(plan0).toHaveLength(l.trip.days);
    expect(plan0[0].date).toBe(l.trip.startDate);
    expect(plan0.every((d) => d.limit === (l.budget.daily[d.date] ?? l.budget.defaultDaily))).toBe(true);
    const today = l.today;
    expect(plan0[today].when).toBe('today');
    expect(plan0.filter((d) => d.when === 'past')).toHaveLength(today);

    const date = plan0[today].date;
    l.setDailyBudget(date, 20_000);
    l.ingest({ source: 'manual', kind: 'purchase', merchantName: '스시', amount: 2000, currency: 'JPY', occurredAt: JST(`${date}T13:00`) });
    let d = l.dailyPlan()[today];
    expect(d).toMatchObject({ limit: 20_000, custom: true });
    expect(d.spent).toBeGreaterThanOrEqual(18_000);
    expect(d.level === 'warn' || d.level === 'over').toBe(true);
    l.setDailyBudget(date, null);
    d = l.dailyPlan()[today];
    expect(d).toMatchObject({ limit: l.budget.defaultDaily, custom: false });
    expect(() => l.setDailyBudget('12/11', 1)).toThrow();
    expect(() => l.setDailyBudget(date, -1)).toThrow();
  });
});
