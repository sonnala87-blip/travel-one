/**
 * 일정 화면 도우미:
 * - 하루 일정의 순서를 바꾸면 시각·이동 수단·이동 시간을 새 순서로 다시 계산한다.
 * - 영업시간('09:00~17:00', '종일')으로 그 시각에 이용할 수 있는지 본다.
 * - 너무 늦은 시각(기본 22시 이후, 새벽 5시 전)이면 안전 경고를 띄운다.
 */
import { estimateTravel, type CityInfo, type Travel } from './autoPlan.js';

type Pt = { lat: number; lng: number };

export const toClock = (min: number): string => {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export const clockToMin = (t?: string): number | null => {
  const m = t ? /^(\d{1,2}):(\d{2})$/.exec(t.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export interface RetimeEntry {
  id: string;
  /** 지금 시각 'HH:MM'. */
  time?: string;
  /** 머무는 시간 (분). */
  minutes: number;
  /** 위치. */
  at: Pt;
}

export interface RetimeResult {
  id: string;
  time: string;
  travel?: Travel;
  /** 일정에 적을 이동 방법 (예: '대중교통 15분'). */
  transport?: string;
}

/**
 * 새 순서(entries)대로 시각을 다시 잡는다. 첫 일정은 원래 일정들 중 가장 이른 시각에 시작한다.
 * start: 첫 일정으로 가는 출발점(보통 숙소).
 */
export function retimeDay(entries: RetimeEntry[], start: Pt | null, info: Pick<CityInfo, 'transitFare'>, travelers = 1): RetimeResult[] {
  const times = entries.map((e) => clockToMin(e.time)).filter((x): x is number => x != null);
  let cur = times.length ? Math.min(...times) : 9 * 60;
  const out: RetimeResult[] = [];
  let prev: Pt | null = start;
  entries.forEach((e, i) => {
    const travel = prev && !(prev.lat === e.at.lat && prev.lng === e.at.lng) ? estimateTravel(prev, e.at, info, travelers) : undefined;
    if (i > 0 && travel) cur += travel.minutes;
    out.push({ id: e.id, time: toClock(cur), ...(travel ? { travel, transport: `${travel.mode} ${travel.minutes}분` } : {}) });
    cur += Math.max(10, e.minutes);
    prev = e.at;
  });
  return out;
}

/** 한 칸 위(-1)·아래(+1)로 옮긴 새 순서. 끝에서 더 못 가면 그대로. */
export function moveInList<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const j = index + dir;
  if (index < 0 || index >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[index], next[j]] = [next[j], next[index]];
  return next;
}

/** '09:00~17:00' → [540, 1020]. '종일'·모르는 글은 null (늘 이용 가능으로 본다). 자정을 넘기면 닫는 시각에 24시간을 더한다. */
export function parseHours(hours?: string): [number, number] | null {
  if (!hours) return null;
  const m = /(\d{1,2}):(\d{2})\s*[~\-–]\s*(\d{1,2}):(\d{2})/.exec(hours);
  if (!m) return null;
  const open = Number(m[1]) * 60 + Number(m[2]);
  let close = Number(m[3]) * 60 + Number(m[4]);
  if (close <= open) close += 24 * 60;
  return [open, close];
}

/** 그 시각에 들어가면 이용할 수 있는지. 문 닫기 30분 전부터는 이용 불가로 본다 (머물 시간이 짧으면 그만큼). */
export function isClosedAt(hours: string | undefined, start: number, stay = 60): boolean {
  const h = parseHours(hours);
  if (!h) return false;
  const [open, close] = h;
  const t = start < open && start + 24 * 60 < close ? start + 24 * 60 : start;
  return t < open || t > close - Math.min(30, Math.max(10, stay / 2));
}

/** 밤늦은 일정인지 (기본 22시 이후 ~ 새벽 5시 전). */
export function isLateAt(start: number, from = 22 * 60): boolean {
  return start >= from || start < 5 * 60;
}

/** 지금 시각(분)이 이 일정 시간대인지: 시작 ≤ 지금 < 다음 일정 시작(없으면 시작+머무는 시간). */
export function isNowSlot(now: number, start: number, nextStart: number | null, stay = 60): boolean {
  return now >= start && now < (nextStart ?? start + stay);
}
