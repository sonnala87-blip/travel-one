/**
 * 여행별 예약·확정 상태 (이 휴대폰에 저장).
 * - confirmedAt: 일정을 확정한 때, done: '예약 완료'로 표시한 일정 id
 * - edit: 확정한 일정을 수정하는 중이면 고치기 전 일정 (앱을 껐다 켜도 되돌릴 수 있게 저장한다)
 * - transport: 국내 여행에서 항공권·교통편 없이 넘어왔는지 ('later'면 일정 탭에서 알려 준다)
 */
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ItineraryItem, ItinerarySnapshot } from '@travel-one/core';
import type { TripPlaces } from './memories';
import { GROUND } from './tripTransport';

export interface BookingState {
  confirmedAt?: string;
  done: string[];
  edit?: { startedAt: string; snapshot: ItinerarySnapshot; places?: TripPlaces };
  transport?: 'later' | 'none';
}

const KEY = (tripId: string) => `travel-one/booking-flow/v1/${tripId}`;
const cache = new Map<string, BookingState>();
const listeners = new Set<(tripId: string) => void>();

async function load(tripId: string): Promise<BookingState> {
  const hit = cache.get(tripId);
  if (hit) return hit;
  let saved: Partial<BookingState> = {};
  try {
    const v = await AsyncStorage.getItem(KEY(tripId));
    if (v) saved = JSON.parse(v) as Partial<BookingState>;
  } catch {
    /* 형식이 맞지 않으면 처음부터 */
  }
  // 읽는 동안 다른 곳에서 먼저 저장했으면 그 값이 맞다
  const now = cache.get(tripId);
  if (now) return now;
  const st: BookingState = { ...saved, done: saved.done ?? [] };
  cache.set(tripId, st);
  return st;
}

/** 일부만 바꿔 저장한다. undefined를 주면 그 값을 지운다. */
export async function saveBooking(tripId: string, patch: Partial<BookingState>): Promise<void> {
  const next = { ...(await load(tripId)), ...patch };
  cache.set(tripId, next);
  listeners.forEach((f) => f(tripId));
  await AsyncStorage.setItem(KEY(tripId), JSON.stringify(next)).catch(() => {});
}

/** 이 여행의 예약 상태. 읽는 동안은 null. */
export function useBooking(tripId: string): [BookingState | null, (patch: Partial<BookingState>) => void] {
  const [st, setSt] = useState<{ id: string; v: BookingState } | null>(() => (cache.has(tripId) ? { id: tripId, v: cache.get(tripId)! } : null));
  useEffect(() => {
    let alive = true;
    const pull = (id: string) => {
      if (id === tripId) load(tripId).then((v) => alive && setSt({ id: tripId, v }));
    };
    pull(tripId);
    listeners.add(pull);
    return () => {
      alive = false;
      listeners.delete(pull);
    };
  }, [tripId]);
  const patch = useCallback((p: Partial<BookingState>) => void saveBooking(tripId, p), [tripId]);
  return [st?.id === tripId ? st.v : null, patch];
}

/** 항공편·기차·버스·자차 일정인지. */
export const isTransportItem = (i: Pick<ItineraryItem, 'category' | 'transport'>) => i.transport === '항공' || (i.category === '교통' && GROUND.test(i.transport ?? ''));
