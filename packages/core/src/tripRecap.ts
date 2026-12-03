/**
 * 여행 돌아보기: 다녀온 여행을 체크 위주로 돌아본다 (만족도, 계획대로 다녔는지, 일정마다 다녀옴·바꿈·안 감, 바꾼 이유,
 * 다음 계획 바람, 맨 끝에 선택 후기). 답은 '내 다음 여행 계획'(PlanPrefs)으로 돌려준다.
 *
 * - 앱이 아는 건 묻지 않는다: 결제 기록이 있는 일정은 '다녀옴'으로 미리 체크해 둔다.
 * - 모두의 통계(익명)는 shareAnonymous=true인 답만, 장소·카테고리·시간대별 결과와 이유만 쓴다. 금액·메모·자유 글은 넣지 않는다.
 */
import { placeNameOf, type RecordItem, type TravelPreferences, type TripRecord } from './tripHistory.js';

export type RecapMood = 1 | 2 | 3 | 4 | 5;
export type Adherence = 'as_planned' | 'some' | 'many' | 'no_plan';
export type RecapResult = 'done' | 'changed' | 'skipped';
export type Pace = -2 | -1 | 0 | 1 | 2;

export interface RecapItem {
  itemId: string;
  result: RecapResult;
  reasons: string[];
  replacedWith?: { title: string; txId?: string };
  /** 앱이 미리 체크한 근거. */
  prefilled?: 'payment';
}

export interface TripRecap {
  tripId: string;
  updatedAt: string;
  completed: boolean;
  mood?: RecapMood;
  liked: string[];
  disliked: string[];
  adherence?: Adherence;
  items: RecapItem[];
  wants: string[];
  pace?: Pace;
  applyToMyPlans: boolean;
  shareAnonymous: boolean;
  note?: string;
  /** 후기 사진 (이 휴대폰 안 파일 이름). 서버에는 보내지 않는다. */
  photos?: string[];
  /** 마지막으로 본 단계 (닫아도 이어서). */
  step?: number;
}

/** 다음 여행 계획에 쓰는 내 설정. */
export interface PlanPrefs {
  /** 여행 속도: -2 아주 여유 ~ 2 빡빡하게. */
  pace: Pace;
  /** 하루 시작 시각 'HH:MM'. */
  startTime: string;
  /** 하루 최대 장소 수 (교통·숙박 뺌). */
  maxStopsPerDay: number;
  /** 이동 여유 (분, 장소 사이에 더 둠). */
  travelBuffer: number;
  wants: string[];
  updatedAt: string;
  /** 어느 여행 돌아보기에서 왔는지. */
  fromTripId?: string;
}

export const LIKED = ['동선이 알맞음', '예산 관리 편함', '결제 자동 기록', '정산 쉬움', '추천 장소 좋음', '이동 안내 정확'] as const;
export const DISLIKED = ['일정 빡빡', '이동 김', '추천이 취향과 다름', '예산 예측 틀림', '결제 인식 틀림', '앱이 어려움'] as const;
export const REASONS = ['시간 모자람', '이동 멂', '날씨', '피곤', '붐빔·줄', '문 닫음·예약 실패', '더 좋은 곳 찾음', '비쌈', '일행 사정'] as const;
export const WANTS = ['출발 늦게', '이동 넉넉히', '하루 3곳까지', '숙소 근처 위주', '비 오면 실내 대안', '식사 여유', '쉬는 시간', '맛집 더'] as const;
export const ADHERENCE_LABEL: Record<Adherence, string> = { as_planned: '거의 그대로', some: '일부 바꿈', many: '많이 바꿈', no_plan: '계획 없이 다님' };
export const PACE_LABEL: Record<Pace, string> = { [-2]: '아주 여유롭게', [-1]: '조금 여유롭게', 0: '이번처럼', 1: '조금 더 많이', 2: '빡빡하게' } as Record<Pace, string>;
export const RESULT_LABEL: Record<RecapResult, string> = { done: '다녀옴', changed: '바꿈', skipped: '안 감' };

/** 돌아보기 대상 일정 (교통·숙박 뺌). */
export const recapTargets = (r: TripRecord): RecordItem[] => r.final.filter((i) => i.category !== '교통' && i.category !== '숙박');

/** 기록 일정의 고유 키 (기록은 고칠 수 없어 순서·제목이 그대로다). */
export const recapItemId = (i: RecordItem, k: number) => `${i.day}-${k}-${placeNameOf(i.title)}`;

/**
 * 새 돌아보기. paidTitles: 결제 기록이 있는 일정 제목 (예: 여행 원장에서 결제 완료된 일정, 결제 가맹점 이름).
 * 있으면 '다녀옴'으로 미리 체크, 없으면 사람이 고르기 전까지 '다녀옴'으로 둔다 (틀린 것만 고치게).
 */
export function newRecap(r: TripRecord, paidTitles: string[] = [], now = new Date().toISOString()): TripRecap {
  const paid = new Set(paidTitles.map((t) => placeNameOf(t).toLowerCase()));
  return {
    tripId: r.tripId,
    updatedAt: now,
    completed: false,
    liked: [],
    disliked: [],
    items: recapTargets(r).map((i, k) => ({ itemId: recapItemId(i, k), result: 'done' as const, reasons: [], ...(paid.has(placeNameOf(i.title).toLowerCase()) ? { prefilled: 'payment' as const } : {}) })),
    wants: [],
    applyToMyPlans: true,
    shareAnonymous: false,
  };
}

/** 일정 결과를 다녀옴 → 바꿈 → 안 감 → 다녀옴 순으로 바꾼다. 다녀옴으로 돌아오면 이유·대신 간 곳을 지운다. */
export function cycleResult(it: RecapItem): RecapItem {
  const next: RecapResult = it.result === 'done' ? 'changed' : it.result === 'changed' ? 'skipped' : 'done';
  if (next === 'done') return { itemId: it.itemId, result: 'done', reasons: [], ...(it.prefilled ? { prefilled: it.prefilled } : {}) };
  return { ...it, result: next, ...(next === 'skipped' ? { replacedWith: undefined } : {}) };
}

/** 계획대로 다녔으면(거의 그대로·계획 없이) 일정 체크·바꾼 이유 단계는 건너뛴다. */
export const skipsItemSteps = (r: Pick<TripRecap, 'adherence'>) => r.adherence === 'as_planned' || r.adherence === 'no_plan';

/** 돌아보기 답 → 다음 여행 계획 설정. 지난 설정(prev)이 있으면 그 위에 고친다. */
export function planPrefsFromRecap(r: TripRecap, prev?: PlanPrefs | null, now = new Date().toISOString()): PlanPrefs {
  const wants = new Set(r.wants);
  let pace: Pace = r.pace ?? prev?.pace ?? 0;
  // 아쉬운 점이 '일정 빡빡'이고 속도를 따로 안 골랐으면 한 단계 여유롭게
  if (r.pace == null && r.disliked.includes('일정 빡빡')) pace = Math.max(-2, pace - 1) as Pace;
  const skipped = r.items.filter((i) => i.result === 'skipped');
  const tired = skipped.filter((i) => i.reasons.some((x) => x === '시간 모자람' || x === '피곤')).length;
  if (r.pace == null && tired >= 2) pace = Math.max(-2, pace - 1) as Pace;
  const baseStops = 5 + pace;
  const maxStopsPerDay = wants.has('하루 3곳까지') ? Math.min(3, baseStops) : Math.max(2, baseStops);
  const far = r.items.filter((i) => i.reasons.includes('이동 멂')).length;
  const travelBuffer = (wants.has('이동 넉넉히') ? 15 : 0) + (r.disliked.includes('이동 김') || far >= 2 ? 10 : 0);
  const startTime = wants.has('출발 늦게') ? '10:30' : (prev?.startTime ?? '09:00');
  return { pace, startTime, maxStopsPerDay, travelBuffer: Math.min(40, travelBuffer), wants: [...wants], updatedAt: now, fromTripId: r.tripId };
}

/** 끝 화면에 보여 줄 '다음 여행은 이렇게 짜 드릴게요' 문장들. */
export function describePlanPrefs(p: PlanPrefs): string[] {
  const out = [`여행 속도: ${PACE_LABEL[p.pace]}`, `하루 출발: ${p.startTime}`, `하루 장소: ${p.maxStopsPerDay}곳까지`];
  if (p.travelBuffer) out.push(`장소 사이 이동 여유 +${p.travelBuffer}분`);
  for (const w of p.wants) if (w !== '출발 늦게' && w !== '하루 3곳까지' && w !== '이동 넉넉히') out.push(w);
  return out;
}

/** 지난 여행 기록으로 배운 취향에 내 계획 설정을 얹는다 ('여행 계획하기'가 코스를 고를 때). */
export function applyPlanPrefs(prefs: TravelPreferences | null, plan: PlanPrefs | null): TravelPreferences | null {
  if (!plan) return prefs;
  const base: TravelPreferences = prefs ?? { trips: 0, stopsPerDay: 5, foodShare: 0.3, avoid: [], liked: [], theme: 'classic' };
  const stopsPerDay = Math.min(base.stopsPerDay || plan.maxStopsPerDay, plan.maxStopsPerDay);
  const theme = plan.pace <= -1 || stopsPerDay < 3.5 ? 'relaxed' : plan.wants.includes('맛집 더') ? 'food' : plan.pace >= 1 ? 'classic' : base.theme;
  return { ...base, stopsPerDay, theme };
}

/** 익명 통계로 보낼 수 있는 값만 (shareAnonymous가 아니면 null). 금액·메모·자유 글·사진은 빼고, 장소·카테고리·시간대·결과·이유만. */
export function anonymousRecapRows(rec: TripRecap, record: TripRecord, city?: string): Array<{ city?: string; place: string; category: string; hour?: number; result: RecapResult; reasons: string[] }> | null {
  if (!rec.shareAnonymous) return null;
  const targets = recapTargets(record);
  return rec.items.flatMap((it) => {
    const k = targets.findIndex((i, n) => recapItemId(i, n) === it.itemId);
    const i = targets[k];
    if (!i) return [];
    return [{ city: city ?? record.city, place: placeNameOf(i.title), category: i.category, hour: i.time ? Number(i.time.slice(0, 2)) : undefined, result: it.result, reasons: [...it.reasons] }];
  });
}

/** 돌아보기를 물어볼지: 여행 마지막 날 다음 날부터 14일, '나중에'는 다음 날까지 숨김, '그만 보기'·완료면 안 물음. */
export function recapPromptDue(r: Pick<TripRecord, 'startDate' | 'days' | 'sample'>, state: { completed?: boolean; dismissed?: boolean; snoozeUntil?: string } | undefined, today: string): boolean {
  if (r.sample || state?.completed || state?.dismissed) return false;
  const end = Date.parse(`${r.startDate}T00:00:00Z`) + (r.days - 1) * 864e5;
  const t = Date.parse(`${today}T00:00:00Z`);
  const from = end + 864e5;
  if (t < from || t > from + 13 * 864e5) return false;
  if (state?.snoozeUntil && today < state.snoozeUntil) return false;
  return true;
}
