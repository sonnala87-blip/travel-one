/**
 * 여행 돌아보기 상태: 여행별 돌아보기 답, 묻기(나중에·그만 보기), 내 다음 여행 계획 설정(PlanPrefs).
 *
 * - 이 휴대폰에 저장하고(누를 때마다 바로), 로그인했으면 서버에도 올린다 (사진은 올리지 않음).
 * - 여행 마지막 날 다음 날 오전 10시(휴대폰 시간)에 로컬 알림 1번. 알림을 누르면 돌아보기로 간다.
 * - 답하지 않아도 기능 제한은 없다.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { anonymousRecapRows, newRecap, planPrefsFromRecap, recapPromptDue, tripPhase, type PlanPrefs, type TripRecap, type TripRecord } from '@travel-one/core';
import { useApp } from './store';
import { useMemories } from './memories';
import { recapApi } from './api';

const KEY = 'travel-one/recaps/v1';

interface PromptState {
  snoozeUntil?: string;
  dismissed?: boolean;
}

interface Saved {
  recaps: Record<string, TripRecap>;
  prompts: Record<string, PromptState>;
  planPrefs: PlanPrefs | null;
  /** 알림을 예약해 둔 여행. */
  scheduled: string[];
  /** 익명 통계 기본 동의 (데이터·권한 화면). */
  shareDefault: boolean;
}

const empty: Saved = { recaps: {}, prompts: {}, planPrefs: null, scheduled: [], shareDefault: false };

interface RecapState {
  loaded: boolean;
  recapOf: (tripId: string) => TripRecap | undefined;
  /** 없으면 새로 만든다 (결제 기록이 있는 일정은 '다녀옴' 표시). */
  ensure: (r: TripRecord) => TripRecap;
  save: (rec: TripRecap) => void;
  complete: (rec: TripRecap, r: TripRecord) => PlanPrefs | null;
  /** 지금 물어볼 여행 (홈 카드). */
  due: TripRecord[];
  snooze: (tripId: string) => void;
  dismiss: (tripId: string) => void;
  planPrefs: PlanPrefs | null;
  shareDefault: boolean;
  setShareDefault: (v: boolean) => void;
}

const Ctx = createContext<RecapState | null>(null);

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** 알림 (휴대폰만). 모듈이 없는 환경이면 조용히 건너뛴다. */
async function notifications() {
  if (Platform.OS === 'web') return null;
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

export function RecapProvider({ children }: { children: React.ReactNode }) {
  const { trips, ledgerOf, auth, user } = useApp();
  const { records } = useMemories();
  const [st, setSt] = useState<Saved>(empty);
  const [loaded, setLoaded] = useState(false);
  const stRef = useRef(st);
  stRef.current = st;

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => v && setSt({ ...empty, ...(JSON.parse(v) as Partial<Saved>) }))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const write = useCallback((f: (s: Saved) => Saved) => {
    setSt((s) => {
      const n = f(s);
      AsyncStorage.setItem(KEY, JSON.stringify(n)).catch(() => {});
      return n;
    });
  }, []);

  // 여행 끝 다음 날 오전 10시 알림 (여행마다 한 번 예약)
  useEffect(() => {
    if (!loaded) return;
    const now = new Date();
    const todo = trips.filter((t) => !t.sample && !st.scheduled.includes(t.id) && tripPhase(t, now.toISOString()).phase !== 'after');
    if (!todo.length) return;
    let alive = true;
    (async () => {
      const N = await notifications();
      if (!N || !alive) return;
      try {
        let perm = await N.getPermissionsAsync();
        if (!perm.granted && perm.canAskAgain) perm = await N.requestPermissionsAsync();
        if (!perm.granted) return;
        if (Platform.OS === 'android') await N.setNotificationChannelAsync('recap', { name: '여행 돌아보기', importance: N.AndroidImportance.DEFAULT });
        const done: string[] = [];
        for (const t of todo) {
          const day = addDaysIso(t.startDate, t.days); // 마지막 날 다음 날
          const [y, m, d] = day.split('-').map(Number);
          const when = new Date(y, m - 1, d, 10, 0, 0);
          if (when.getTime() <= Date.now()) continue;
          await N.scheduleNotificationAsync({
            identifier: `recap-${t.id}`,
            content: { title: `${t.name} 어땠나요?`, body: '1분이면 돼요. 체크만 하면 다음 여행을 더 잘 짜 드릴게요.', data: { recapTripId: t.id } },
            trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: when, channelId: 'recap' },
          });
          done.push(t.id);
        }
        if (done.length && alive) write((s) => ({ ...s, scheduled: [...new Set([...s.scheduled, ...done])] }));
      } catch {
        /* 알림을 못 쓰면 홈 카드로만 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [loaded, trips, st.scheduled, write]);

  const push = useCallback(
    (rec: TripRecap, r?: TripRecord) => {
      if (!user) return;
      const anon = r ? anonymousRecapRows(rec, r) : null;
      const { photos: _p, ...body } = rec;
      recapApi.put(auth, rec.tripId, { ...body, ...(anon ? { anon } : {}) }).catch(() => {});
    },
    [auth, user],
  );

  const today = localDay();
  const due = useMemo(() => records.filter((r) => recapPromptDue(r, { ...st.prompts[r.tripId], completed: st.recaps[r.tripId]?.completed }, today)), [records, st.prompts, st.recaps, today]);

  const value: RecapState = {
    loaded,
    recapOf: (id) => st.recaps[id],
    ensure: (r) => {
      const have = stRef.current.recaps[r.tripId];
      if (have) return have;
      const l = ledgerOf(r.tripId);
      const paid = l ? [...l.itinerary.filter((i) => i.isPaid).map((i) => i.title), ...l.list({}).map((t) => l.merchantOf(t))] : [];
      const rec = { ...newRecap(r, paid), shareAnonymous: stRef.current.shareDefault };
      write((s) => ({ ...s, recaps: { ...s.recaps, [r.tripId]: rec } }));
      return rec;
    },
    save: (rec) => write((s) => ({ ...s, recaps: { ...s.recaps, [rec.tripId]: { ...rec, updatedAt: new Date().toISOString() } } })),
    complete: (rec, r) => {
      const done = { ...rec, completed: true, updatedAt: new Date().toISOString() };
      const plan = done.applyToMyPlans ? planPrefsFromRecap(done, stRef.current.planPrefs) : null;
      write((s) => ({ ...s, recaps: { ...s.recaps, [rec.tripId]: done }, ...(plan ? { planPrefs: plan } : {}) }));
      push(done, r);
      if (plan && user) recapApi.putPlanPrefs(auth, plan).catch(() => {});
      notifications().then((N) => N?.cancelScheduledNotificationAsync(`recap-${rec.tripId}`).catch(() => {}));
      return plan;
    },
    due,
    snooze: (id) => write((s) => ({ ...s, prompts: { ...s.prompts, [id]: { ...s.prompts[id], snoozeUntil: addDaysIso(today, 1) } } })),
    dismiss: (id) => write((s) => ({ ...s, prompts: { ...s.prompts, [id]: { ...s.prompts[id], dismissed: true } } })),
    planPrefs: st.planPrefs,
    shareDefault: st.shareDefault,
    setShareDefault: (v) => write((s) => ({ ...s, shareDefault: v })),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRecaps(): RecapState {
  const v = useContext(Ctx);
  if (!v) throw new Error('RecapProvider 밖에서 useRecaps 사용');
  return v;
}

/** 알림을 누르면 그 여행 돌아보기로 (App이 내비게이션에 연결한다). */
export async function onRecapNotification(open: (tripId: string) => void): Promise<() => void> {
  const N = await notifications();
  if (!N) return () => {};
  const go = (r: { notification: { request: { content: { data?: Record<string, unknown> } } } } | null) => {
    const id = r?.notification.request.content.data?.recapTripId;
    if (typeof id === 'string') open(id);
  };
  N.getLastNotificationResponseAsync()
    .then((r) => go(r as never))
    .catch(() => {});
  const sub = N.addNotificationResponseReceivedListener((r) => go(r as never));
  return () => sub.remove();
}
