import { describe, expect, it } from 'vitest';
import { anonymousRecapRows, applyPlanPrefs, cycleResult, describePlanPrefs, newRecap, planPrefsFromRecap, recapPromptDue, recapTargets, sampleTripRecord, skipsItemSteps } from '../src/index.js';

const rec = sampleTripRecord('2026-12-03T00:00:00Z');

describe('여행 돌아보기', () => {
  it('교통·숙박을 뺀 일정마다 다녀옴으로 시작하고, 결제 기록이 있는 곳은 미리 체크 표시', () => {
    const r = newRecap(rec, ['스스키노 징기스칸']);
    expect(r.items.length).toBe(recapTargets(rec).length);
    expect(r.items.every((i) => i.result === 'done')).toBe(true);
    const pre = r.items.filter((i) => i.prefilled === 'payment');
    expect(pre.length).toBe(1);
    expect(pre[0].itemId).toContain('스스키노 징기스칸');
    expect(r.applyToMyPlans).toBe(true);
    expect(r.shareAnonymous).toBe(false);
  });

  it('누를 때마다 다녀옴 → 바꿈 → 안 감 → 다녀옴, 다녀옴으로 돌아오면 이유를 지운다', () => {
    let it0 = newRecap(rec).items[0];
    it0 = cycleResult(it0);
    expect(it0.result).toBe('changed');
    it0 = { ...it0, reasons: ['날씨'], replacedWith: { title: '실내 카페' } };
    it0 = cycleResult(it0);
    expect(it0.result).toBe('skipped');
    expect(it0.replacedWith).toBeUndefined();
    expect(it0.reasons).toEqual(['날씨']);
    it0 = cycleResult(it0);
    expect(it0).toMatchObject({ result: 'done', reasons: [] });
  });

  it('거의 그대로·계획 없이면 일정 체크 단계를 건너뛴다', () => {
    expect(skipsItemSteps({ adherence: 'as_planned' })).toBe(true);
    expect(skipsItemSteps({ adherence: 'no_plan' })).toBe(true);
    expect(skipsItemSteps({ adherence: 'some' })).toBe(false);
  });

  it('답을 다음 여행 계획 설정으로 바꾼다', () => {
    const r = newRecap(rec);
    r.disliked = ['일정 빡빡', '이동 김'];
    r.wants = ['출발 늦게', '하루 3곳까지', '맛집 더'];
    r.items[0] = { ...r.items[0], result: 'skipped', reasons: ['피곤'] };
    r.items[1] = { ...r.items[1], result: 'skipped', reasons: ['시간 모자람'] };
    const p = planPrefsFromRecap(r, null, '2026-12-03T00:00:00Z');
    expect(p.pace).toBe(-2);
    expect(p.startTime).toBe('10:30');
    expect(p.maxStopsPerDay).toBe(3);
    expect(p.travelBuffer).toBe(10);
    expect(describePlanPrefs(p)).toContain('맛집 더');
    // 고른 속도가 있으면 그대로
    expect(planPrefsFromRecap({ ...r, pace: 1 }).pace).toBe(1);
  });

  it('계획 설정이 코스 취향을 바꾼다', () => {
    const p = planPrefsFromRecap({ ...newRecap(rec), pace: -1 });
    expect(applyPlanPrefs(null, p)?.theme).toBe('relaxed');
    const food = planPrefsFromRecap({ ...newRecap(rec), pace: 0, wants: ['맛집 더'] });
    expect(applyPlanPrefs({ trips: 1, stopsPerDay: 5, foodShare: 0.2, avoid: [], liked: [], theme: 'classic' }, food)?.theme).toBe('food');
    expect(applyPlanPrefs(null, null)).toBeNull();
  });

  it('익명 통계는 동의한 답만, 금액·메모 없이', () => {
    const r = { ...newRecap(rec), note: '비밀 메모' };
    expect(anonymousRecapRows(r, rec)).toBeNull();
    const rows = anonymousRecapRows({ ...r, shareAnonymous: true }, rec)!;
    expect(rows.length).toBe(r.items.length);
    expect(JSON.stringify(rows)).not.toContain('비밀');
    expect(Object.keys(rows[0]).sort()).toEqual(['category', 'city', 'hour', 'place', 'reasons', 'result']);
  });

  it('마지막 날 다음 날부터 14일 동안 묻고, 나중에·그만 보기·완료를 따른다', () => {
    const t = { startDate: '2026-11-20', days: 4 };
    expect(recapPromptDue(t, undefined, '2026-11-23')).toBe(false);
    expect(recapPromptDue(t, undefined, '2026-11-24')).toBe(true);
    expect(recapPromptDue(t, undefined, '2026-12-07')).toBe(true);
    expect(recapPromptDue(t, undefined, '2026-12-08')).toBe(false);
    expect(recapPromptDue(t, { snoozeUntil: '2026-11-25' }, '2026-11-24')).toBe(false);
    expect(recapPromptDue(t, { snoozeUntil: '2026-11-25' }, '2026-11-25')).toBe(true);
    expect(recapPromptDue(t, { dismissed: true }, '2026-11-25')).toBe(false);
    expect(recapPromptDue(t, { completed: true }, '2026-11-25')).toBe(false);
    expect(recapPromptDue({ ...t, sample: true }, undefined, '2026-11-25')).toBe(false);
  });
});

describe('여행 계획하기에 돌아보기 반영', () => {
  it('여유롭게를 고르면 여유 코스를 먼저 보여 준다', async () => {
    const { mockTravelProviders, suggestCourses, planPrefsFromRecap: pp, newRecap: nr } = await import('../src/index.js');
    const providers = mockTravelProviders();
    const req = { country: 'JP', city: '오사카', startDate: '2027-03-10', endDate: '2027-03-13', travelers: 2, budget: 3_000_000 };
    const flight = (await providers.flights.searchFlights(req))[0];
    const hotel = (await providers.hotels.searchHotels(req, flight))[0];
    const plan = pp({ ...nr(rec), pace: -2 });
    const courses = await suggestCourses(req, flight, hotel, providers, [], plan);
    expect(courses[0].theme).toBe('relaxed');
    expect(courses[0].recommended).toContain('돌아보기');
  });
});
