/**
 * 지나간 여행 기록: 다녀온 여행의 마지막 일정(유저가 고친 것까지)을 그대로 남기고,
 * '여행 계획하기'가 코스를 짤 때 참고한다.
 *
 * - 기록은 고칠 수 없다 (지우기만). 앱이 짜 준 일정(planned)과 실제로 남은 일정(final)을 같이 둔다.
 * - 배우는 것: 하루에 다닌 곳 수(속도), 먹거리 비중, 유저가 빼 버린 장소, 직접 넣은 장소.
 */
import type { Course, CourseTheme } from './autoPlan.js';

export interface RecordItem {
  day: number;
  title: string;
  category: string;
  time?: string;
  place?: string;
  estimatedCost: number;
}

export interface TripRecord {
  tripId: string;
  name: string;
  country?: string;
  city?: string;
  startDate: string;
  days: number;
  /** 기록으로 남긴 시각. */
  archivedAt: string;
  /** 앱이 짜 준 일정 (여행 계획하기로 만들었을 때). */
  planned?: RecordItem[];
  /** 여행이 끝났을 때 남아 있던 일정. */
  final: RecordItem[];
  /** 체험용 예시 기록. */
  sample?: boolean;
}

/** 일정 제목에서 장소 이름만 (예: '점심 · 이치란 도톤보리' → '이치란 도톤보리'). */
export const placeNameOf = (title: string) => title.replace(/^(점심|저녁|간식)\s*·\s*/, '').trim();

const isTransport = (i: RecordItem) => i.category === '교통' || i.category === '숙박';

/** 앱이 짜 준 것과 비교해 유저가 뺀 곳·넣은 곳. */
export function recordChanges(r: TripRecord): { removed: string[]; added: string[] } {
  if (!r.planned) return { removed: [], added: [] };
  const key = (i: RecordItem) => placeNameOf(i.title);
  const fin = new Set(r.final.map(key));
  const plan = new Set(r.planned.map(key));
  return {
    removed: r.planned.filter((i) => !isTransport(i) && !fin.has(key(i))).map(key),
    added: r.final.filter((i) => !isTransport(i) && !plan.has(key(i))).map(key),
  };
}

export interface TravelPreferences {
  /** 참고한 지난 여행 수. */
  trips: number;
  /** 하루 평균 일정 수 (교통·숙박 뺌). */
  stopsPerDay: number;
  /** 먹거리 비중 0~1. */
  foodShare: number;
  /** 지난번에 유저가 뺀 장소 (다시 넣지 않는다). */
  avoid: string[];
  /** 유저가 직접 넣은 장소 (다시 가면 넣어 준다). */
  liked: string[];
  /** 이 취향에 맞는 코스 테마. */
  theme: CourseTheme;
}

/** 지난 여행 기록 → 취향. 기록이 없으면 null. */
export function learnPreferences(records: TripRecord[]): TravelPreferences | null {
  const rs = records.filter((r) => r.final.length);
  if (!rs.length) return null;
  let stops = 0;
  let food = 0;
  let days = 0;
  const avoid = new Set<string>();
  const liked = new Set<string>();
  for (const r of rs) {
    const items = r.final.filter((i) => !isTransport(i));
    stops += items.length;
    food += items.filter((i) => i.category === '식비').length;
    days += Math.max(1, r.days);
    const ch = recordChanges(r);
    ch.removed.forEach((x) => avoid.add(x));
    ch.added.forEach((x) => liked.add(x));
  }
  const stopsPerDay = stops / days;
  const foodShare = stops ? food / stops : 0;
  for (const x of liked) avoid.delete(x);
  const theme: CourseTheme = stopsPerDay < 3.5 ? 'relaxed' : foodShare >= 0.45 ? 'food' : 'classic';
  return { trips: rs.length, stopsPerDay: Math.round(stopsPerDay * 10) / 10, foodShare: Math.round(foodShare * 100) / 100, avoid: [...avoid], liked: [...liked], theme };
}

const THEME_LABEL: Record<CourseTheme, string> = { classic: '명소 위주', food: '먹거리 위주', relaxed: '여유롭게' };

/** 취향에 맞는 코스를 맨 앞으로, 이유를 붙인다. */
export function rankCoursesByHistory(courses: Course[], prefs: TravelPreferences | null): Course[] {
  if (!prefs) return courses;
  const out = courses.map((c) =>
    c.theme === prefs.theme
      ? { ...c, recommended: prefs.trips ? `지난 여행 ${prefs.trips}번을 보면 ${THEME_LABEL[prefs.theme]} 다니셨어요 (하루 평균 ${prefs.stopsPerDay}곳)` : `여행 돌아보기에서 고른 대로 ${THEME_LABEL[prefs.theme]} 코스를 먼저 보여 드려요` }
      : c,
  );
  return [...out.filter((c) => c.theme === prefs.theme), ...out.filter((c) => c.theme !== prefs.theme)];
}

/** 체험용 지난 여행 기록 (삿포로 겨울 3박 4일, 둘째 날 일정을 바꾼 기록). */
export function sampleTripRecord(now = new Date().toISOString()): TripRecord {
  const y = Number(now.slice(0, 4)) - (Number(now.slice(5, 7)) >= 3 ? 0 : 1);
  const start = `${y}-02-04`;
  const it = (day: number, time: string, title: string, category: string, place: string, cost: number): RecordItem => ({ day, time, title, category, place, estimatedCost: cost });
  const planned = [
    it(0, '09:10', '대한항공 KE765 ICN→CTS', '교통', 'ICN', 320000),
    it(0, '15:00', '삿포로 그랜드 호텔 체크인 (3박)', '숙박', '오도리', 360000),
    it(0, '17:30', '오도리 공원 눈축제', '관광', '오도리', 0),
    it(0, '19:00', '저녁 · 스스키노 징기스칸', '식비', '스스키노', 35000),
    it(1, '10:00', '오타루 운하', '관광', '오타루', 0),
    it(1, '12:30', '점심 · 오타루 해산물 덮밥', '식비', '오타루', 30000),
    it(1, '15:00', '르타오 본점', '쇼핑', '오타루', 15000),
    it(1, '19:00', '저녁 · 스프카레 가라쿠', '식비', '스스키노', 18000),
    it(2, '10:00', '삿포로 맥주 박물관', '관광', '히가시구', 10000),
    it(2, '13:00', '점심 · 라멘 요코초', '식비', '스스키노', 12000),
    it(2, '16:00', '모이와야마 로프웨이', '관광', '미나미구', 20000),
    it(3, '11:30', '대한항공 KE766 CTS→ICN 귀국', '교통', 'CTS', 0),
  ];
  const final = planned
    .filter((x) => x.title !== '르타오 본점')
    .concat([it(1, '16:00', '오르골당 본관', '쇼핑', '오타루', 25000)])
    .sort((a, b) => a.day - b.day || (a.time ?? '').localeCompare(b.time ?? ''));
  return { tripId: `sample-record-sapporo-${y}`, name: `삿포로 겨울 여행 (${y})`, country: 'JP', city: '삿포로', startDate: start, days: 4, archivedAt: now, planned, final, sample: true };
}
