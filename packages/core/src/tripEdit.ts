/**
 * 확정한 일정 다시 수정하기 (Son 2026-12-27): 고치기 전 상태를 담아 두고, 무엇이 바뀌었는지 보여 주고, 원하면 되돌린다.
 * 예약 자체는 앱이 바꾸지 않는다. 예약한 일정이 바뀌거나 빠지면 알려 주기만 한다.
 */
import type { ItineraryItem, Trip } from './types.js';

/** 고치기 전 일정과 여행 날짜·도시. JSON으로 저장할 수 있다. */
export interface ItinerarySnapshot {
  trip: Pick<Trip, 'name' | 'startDate' | 'days' | 'utcOffsetMinutes' | 'localCurrencies' | 'stops'>;
  items: ItineraryItem[];
  /** 결제 → 일정 연결 (일정을 지우면 끊기므로 되돌릴 때 다시 잇는다). */
  txLinks: Record<string, string>;
  scheduledLinks: Record<string, string>;
}

export type ItineraryChangeKind = 'added' | 'removed' | 'cost' | 'time' | 'moved' | 'detail';

export interface ItineraryChange {
  id: string;
  kinds: ItineraryChangeKind[];
  title: string;
  before?: ItineraryItem;
  after?: ItineraryItem;
}

export interface ItineraryDiff {
  changes: ItineraryChange[];
  /** 여행 날짜·기간·도시가 바뀌었으면 [전, 후]. */
  dates?: [string, string];
  cities?: [string, string];
  /** 아직 안 낸 비용 합계 (1인, 원). */
  costBefore: number;
  costAfter: number;
}

const unpaid = (list: ItineraryItem[]) => list.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const range = (t: ItinerarySnapshot['trip']) => `${t.startDate} ~ ${addDays(t.startDate, t.days - 1)}`;
const route = (t: ItinerarySnapshot['trip']) => (t.stops ?? []).map((s) => s.city).join(' → ');
/** 같은 일정으로 볼 이름·종류 (코스를 다시 짜면 id가 새로 생긴다). */
const sameKey = (i: ItineraryItem) => `${i.category}|${i.title}`;

/** 고치기 전(before)과 지금(after)을 견준다. id가 같으면 같은 일정, 아니면 이름·종류가 같은 것끼리 짝짓는다. */
export function diffItinerary(before: ItinerarySnapshot, after: Pick<ItinerarySnapshot, 'trip' | 'items'>): ItineraryDiff {
  const left = new Map(after.items.map((i) => [i.id, i]));
  const pairs: Array<[ItineraryItem, ItineraryItem | undefined]> = [];
  const unmatched: ItineraryItem[] = [];
  for (const b of before.items) {
    const a = left.get(b.id);
    // id만 같고 이름·종류가 다 다르면 새 일정이 빈 번호를 물려받은 것일 수 있어 뒤에서 이름으로 다시 찾는다
    if (a && (a.title === b.title || (a.category === b.category && a.day === b.day))) {
      pairs.push([b, a]);
      left.delete(b.id);
    } else unmatched.push(b);
  }
  for (const b of unmatched) {
    const cands = [...left.values()].filter((x) => sameKey(x) === sameKey(b));
    const a = cands.find((x) => x.day === b.day) ?? cands[0];
    if (a) left.delete(a.id);
    pairs.push([b, a]);
  }
  const changes: ItineraryChange[] = [];
  for (const [b, a] of pairs) {
    if (!a) {
      changes.push({ id: b.id, kinds: ['removed'], title: b.title, before: b });
      continue;
    }
    const kinds: ItineraryChangeKind[] = [];
    if (a.day !== b.day) kinds.push('moved');
    if ((a.time ?? '') !== (b.time ?? '')) kinds.push('time');
    if (a.estimatedCost !== b.estimatedCost) kinds.push('cost');
    if (a.title !== b.title || a.category !== b.category || (a.place ?? '') !== (b.place ?? '')) kinds.push('detail');
    if (kinds.length) changes.push({ id: a.id, kinds, title: a.title, before: b, after: a });
  }
  for (const a of left.values()) changes.push({ id: a.id, kinds: ['added'], title: a.title, after: a });
  const at = (c: ItineraryChange) => c.after ?? c.before!;
  changes.sort((x, y) => at(x).day - at(y).day || (at(x).time ?? '99:99').localeCompare(at(y).time ?? '99:99'));
  const dates: [string, string] = [range(before.trip), range(after.trip)];
  const cities: [string, string] = [route(before.trip), route(after.trip)];
  return {
    changes,
    ...(dates[0] !== dates[1] ? { dates } : {}),
    ...(cities[0] !== cities[1] ? { cities } : {}),
    costBefore: unpaid(before.items),
    costAfter: unpaid(after.items),
  };
}

/** 바뀐 곳 가운데 예약해 둔 일정. 날짜·도시가 바뀌면 예약이 전부 영향을 받는다. */
export function affectedBookings(diff: ItineraryDiff, before: ItinerarySnapshot, bookedIds: Iterable<string>): ItineraryItem[] {
  const booked = new Set(bookedIds);
  const all = before.items.filter((i) => booked.has(i.id));
  if (diff.dates || diff.cities) return all;
  const touched = new Set(diff.changes.filter((c) => c.before).map((c) => c.before!.id));
  return all.filter((i) => touched.has(i.id));
}
