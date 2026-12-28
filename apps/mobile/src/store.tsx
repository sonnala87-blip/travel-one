/**
 * 앱 상태: 기기 안의 결제 원장(TripLedger)을 그대로 쓴다 (오프라인 우선).
 * 1단계에서 서버 동기화(SyncQueue → /api/v1)와 로컬 암호화 저장을 붙인다.
 */
import { merchantLabel } from '@travel-one/core';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  BudgetForecastEngine,
  ConnectionRegistry,
  ItineraryReplanner,
  SAMPLE_CONNECTORS,
  TripLedger,
  createTokyoLedger,
  createBusanPastLedger,
  buildTrip,
  bookingToLedger,
  sampleFxRates,
  type NewTripInput,
  type Forecast,
  type IngestResult,
  type PaymentSignal,
  type ServiceConnection,
  type ParsedBookingEmail,
} from '@travel-one/core';
import { AuthClient, type User } from './api';
import { pruneReceiptPhotos } from './receiptPhoto';
import { useTripSync, type SyncState, type TripEntry } from './tripSync';
import { clearDeviceState, loadDeviceState, saveDeviceState } from './persist';
import { AppState as RNAppState, Platform } from 'react-native';
import { PaymentNotifications, isSupported as alertsSupported, type PaymentNotification } from '../modules/payment-notifications';
import { parseNativeNotification } from './cardAlerts';
import { createSecretStore } from './secureStore';
import { SIM_EVENTS } from './simulator';
import { money, won } from './format';

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  transactionId?: string;
}

export interface TripSummary {
  id: string;
  name: string;
  startDate: string;
  days: number;
  utcOffsetMinutes: number;
  sample: boolean;
  shared: boolean;
}

interface AppState {
  /** 지금 보고 있는 여행의 원장. 여행이 하나도 없으면 체험용 예시 원장(화면에 쓰이지 않음). */
  ledger: TripLedger;
  /** 기기에 있는 여행 목록. */
  trips: TripSummary[];
  activeTripId: string | null;
  hasTrips: boolean;
  switchTrip: (id: string) => void;
  /** 여행 id → 원장 (지금 보는 여행이 아니어도). */
  ledgerOf: (id: string) => TripLedger | undefined;
  createTrip: (input: Omit<NewTripInput, 'userId'>) => TripLedger;
  deleteTrip: (id: string) => void;
  /** 체험용 도쿄 여행을 (다시) 만들고 그 여행으로 바꾼다. */
  addSampleTrip: () => void;
  /** 여행 공유 (로그인 필요). */
  share: ReturnType<typeof useTripSync>;
  /** 공유 여행이면 동기화 정보. */
  remoteOf: (id: string | null) => TripEntry['remote'];
  syncStatusOf: (id: string | null) => SyncState | undefined;
  forecast: Forecast;
  engine: BudgetForecastEngine;
  replanner: ItineraryReplanner;
  connections: ConnectionRegistry;
  /** 원장이 바뀔 때마다 증가 (화면 다시 그리기). */
  version: number;
  refresh: () => void;
  toast: Toast | null;
  showToast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: () => void;
  ingest: (sig: PaymentSignal | PaymentSignal[]) => IngestResult[];
  applyBooking: (p: ParsedBookingEmail) => ReturnType<TripLedger['applyBooking']>;
  fireSim: (id: string) => void;
  reset: () => void;
  offline: boolean;
  setOffline: (v: boolean) => void;
  lastSyncedAt: string;
  /** 기기에 저장된 데이터를 다 불러왔는지. */
  hydrated: boolean;
  /** 마지막으로 기기에 저장한 시각. */
  savedAt: string | null;
  auth: AuthClient;
  user: User | null;
  setUser: (u: User | null) => void;
  /** 로그인 확인이 끝났는지 (저장된 로그인으로 자동 로그인 시도). */
  authChecked: boolean;
  /** 로그인 없이 둘러보기. */
  guest: boolean;
  setGuest: (v: boolean) => void;
  /** 결제처럼 보이는 알림을 보냈지만 아직 고르지 않은 앱이 새로 생겼을 때 증가 (화면 갱신용). */
  alertCandidatesVersion: number;
}

const Ctx = createContext<AppState | null>(null);

const ACTION_TEXT: Record<string, string> = {
  created: '등록됨',
  merged: '같은 결제로 합쳐짐',
  updated: '청구 확정',
  needs_review: '확인 필요',
  voided: '승인 취소됨',
  refunded: '환불 반영됨',
  released: '보증금 해제됨',
  asset_movement: '자산 이동 (지출 아님)',
  dropped_duplicate_signal: '같은 알림이라 무시함',
  ignored_no_consent: '수집 권한이 꺼져 있어 무시함',
  deferred: '원거래 대기 중',
  no_match: '맞는 거래 없음',
  insufficient_balance: '잔액 부족 · 지갑에서 실제 잔액을 맞춰주세요',
  rejected: '거부됨',
};

const SAMPLE_ID = 'trip-tokyo';
const ME = 'me';
const makeSample = () => createTokyoLedger({ seed: true, userId: ME });
const realNow = () => new Date().toISOString();

/** 저장된 원장 되살리기. 예시 여행은 시계가 여행 2일차에 고정, 실제 여행은 지금 시각. */
function restoreLedger(state: Parameters<typeof TripLedger.fromState>[0], sample: boolean): TripLedger {
  if (sample) {
    const base = createTokyoLedger();
    return TripLedger.fromState(state, { fx: base.fx, now: () => base.now() });
  }
  return TripLedger.fromState(state, { fx: sampleFxRates(state.trip.baseCurrency), now: realNow });
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  /** 여행 id → 원장. 화면 갱신은 tripsVersion·activeId로. */
  const ledgers = useRef(new Map<string, TripEntry>());
  const placeholder = useMemo(makeSample, []);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tripsVersion, setTripsVersion] = useState(0);
  const ledger = (activeId && ledgers.current.get(activeId)?.ledger) || placeholder;
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [offline, setOffline] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(() => ledger.now());
  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const auth = useMemo(() => new AuthClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [guest, setGuest] = useState(false);
  const [alertCandidatesVersion, setAlertCandidatesVersion] = useState(0);
  const engine = useMemo(() => new BudgetForecastEngine(), []);
  const replanner = useMemo(() => new ItineraryReplanner(engine), [engine]);
  // 계정 연결은 여행이 아니라 사용자 것: 여행을 바꿔도 그대로
  const [connections, setConnections] = useState(() => {
    const r = new ConnectionRegistry(createSecretStore(), ME, realNow);
    for (const c of SAMPLE_CONNECTORS) r.register(c);
    return r;
  });

  // 앱을 켜면: 기기에 저장된 원장·연결 기록 불러오기 + 저장된 로그인으로 자동 로그인
  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await loadDeviceState();
      if (alive && s) {
        let skipped = 0;
        for (const [id, t] of Object.entries(s.trips)) {
          try {
            ledgers.current.set(id, { ledger: restoreLedger(t.ledger, !!t.sample), sample: !!t.sample, remote: t.remote });
          } catch {
            /* 형식이 맞지 않는 여행은 건너뜀 */
            skipped++;
          }
        }
        try {
          const r = new ConnectionRegistry(createSecretStore(), ME, realNow);
          for (const c of SAMPLE_CONNECTORS) r.register(c);
          r.restore(s.connections ?? []);
          setConnections(r);
        } catch {
          /* 연결 기록 형식이 맞지 않으면 비워 둠 */
        }
        setActiveId(s.activeTripId && ledgers.current.has(s.activeTripId) ? s.activeTripId : ([...ledgers.current.keys()][0] ?? null));
        // 결제 기록을 지웠거나 권한을 끈 뒤 남은 영수증 사진 정리
        const refs = new Set<string>();
        for (const e of ledgers.current.values()) {
          for (const g of e.ledger.storedSignals()) if (g.rawRef) refs.add(g.rawRef);
          for (const t of e.ledger.list({ includeDeleted: true })) if (t.originalDataReference) refs.add(t.originalDataReference);
        }
        // 되살리지 못한 여행이 있으면 그 여행 사진일 수 있으니 지우지 않는다
        if (!skipped) pruneReceiptPhotos(refs).catch(() => {});
        setTripsVersion((v) => v + 1);
        setSavedAt(s.savedAt);
      }
      if (alive) setHydrated(true);
    })();
    auth
      .resume()
      .then((u) => {
        if (!alive) return;
        if (u === 'offline') setGuest(true); // 오프라인: 기기 데이터로 계속
        else setUser(u);
      })
      .finally(() => alive && setAuthChecked(true));
    return () => {
      alive = false;
    };
  }, [auth]);

  // 웹 테스트판: 여행이 하나라도 생기면 '다녀온 여행' 예시(부산)를 한 번 넣어 사용 내역 화면을 볼 수 있게 (Son 2026-12-17)
  useEffect(() => {
    if (Platform.OS !== 'web' || !hydrated || !ledgers.current.size) return;
    const KEY = 'travel-one/demo-past-trip';
    const store = typeof window !== 'undefined' ? window.localStorage : null;
    if (!store || store.getItem(KEY) || ledgers.current.has('trip-busan-past')) return;
    store.setItem(KEY, '1');
    ledgers.current.set('trip-busan-past', { ledger: createBusanPastLedger({ userId: ME, now: realNow }), sample: false });
    setTripsVersion((v) => v + 1);
  }, [hydrated, tripsVersion]);

  // 바뀔 때마다 기기에 저장 (짧게 모아서)
  useEffect(() => {
    if (!hydrated) return;
    const h = setTimeout(() => {
      const at = new Date().toISOString();
      const trips = Object.fromEntries([...ledgers.current].map(([id, t]) => [id, { ledger: t.ledger.exportState(), sample: t.sample, remote: t.remote }]));
      saveDeviceState({ savedAt: at, activeTripId: activeId, trips, connections: connections.list() })
        .then(() => setSavedAt(at))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(h);
  }, [hydrated, ledger, connections, version, activeId, tripsVersion]);
  const simLast = useRef<{ notif?: PaymentSignal }>({});
  const toastSeq = useRef(0);

  useEffect(() => ledger.subscribe(() => setVersion((v) => v + 1)), [ledger]);
  useEffect(() => {
    if (!offline) setLastSyncedAt(ledger.now());
  }, [version, offline, ledger]);

  const forecast = useMemo(() => engine.run(ledger), [engine, ledger, version]);

  const showToast = useCallback((t: Omit<Toast, 'id'>) => setToast({ ...t, id: ++toastSeq.current }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  const toastFor = useCallback(
    (results: IngestResult[]) => {
      const r = results[results.length - 1];
      const t = r.transaction;
      // 자동 등록 알림: '¥1,200 로손 시부야점 등록됨 · 식비'
      const text = t
        ? `${money(t.originalAmount, t.originalCurrency)} ${merchantLabel(ledger.merchantOf(t))} ${ACTION_TEXT[r.action] ?? r.action}${r.action === 'created' ? ` · ${ledger.categoryOf(t)}` : ''}${results.length > 1 ? ` (${results.length}건)` : ''}`
        : (ACTION_TEXT[r.action] ?? r.action) + (r.reason ? ` · ${r.reason}` : '');
      // 승인 금액(환율 추정)과 카드사 확정 금액이 다르면 왜 남은 돈이 바뀌었는지 알려 준다
      const diff = t && t.confirmedBaseAmount != null && (r.action === 'updated' || r.action === 'merged') ? t.confirmedBaseAmount - t.estimatedBaseAmount : 0;
      const sign = diff > 0 ? '+' : '−';
      showToast({ text: diff ? `${ledger.merchantOf(t!)} · 카드사 확정 금액으로 바뀌었어요 (${sign}${won(Math.abs(diff))})` : text, transactionId: t?.transactionId });
    },
    [ledger, showToast],
  );

  const changed = useCallback(() => {
    setTripsVersion((v) => v + 1);
    setVersion((v) => v + 1);
  }, []);
  const notify = useCallback((text: string) => showToast({ text }), [showToast]);
  const share = useTripSync({ ledgers, activeId, setActiveId, auth, user, changed, notify, version });

  const ingest = useCallback(
    (sig: PaymentSignal | PaymentSignal[]) => {
      const list = Array.isArray(sig) ? sig : [sig];
      share.noteSignals(activeId, list);
      const results = list.map((x) => ledger.ingest(x));
      toastFor(results);
      setVersion((v) => v + 1);
      return results;
    },
    [ledger, toastFor, share, activeId],
  );

  /** 예약 메일에서 읽은 예약 넣기: 확정 → 결제, 취소 → 취소, 후불 → 결제 예정 금액. */
  const applyBooking = useCallback(
    (p: ParsedBookingEmail) => {
      const sig = bookingToLedger(p).signal;
      if (sig) share.noteSignals(activeId, [sig]);
      const r = ledger.applyBooking(p);
      if (r.kind === 'signal') toastFor([r.result]);
      else if (r.kind === 'scheduled') showToast({ text: `결제 예정 ${money(r.scheduled.amount, ledger.trip.baseCurrency)} ${r.scheduled.title} 추가됨` });
      else showToast({ text: r.reason });
      setVersion((v) => v + 1);
      return r;
    },
    [ledger, toastFor, showToast, share, activeId],
  );

  // 안드로이드 카드 결제 알림: 앱이 켜질 때 쌓인 것을 가져오고, 켜져 있는 동안은 바로 받는다
  useEffect(() => {
    if (!hydrated || !alertsSupported) return;
    const handle = (list: PaymentNotification[]) => {
      const sigs = list.map(parseNativeNotification).flatMap((r) => (r.signal ? [r.signal] : []));
      if (sigs.length) ingest(sigs);
    };
    handle(PaymentNotifications.drain());
    const sub = PaymentNotifications.onPayment((n) => handle([n]));
    const cand = PaymentNotifications.onCandidate(() => setAlertCandidatesVersion((v) => v + 1));
    const app = RNAppState.addEventListener('change', (s) => s === 'active' && handle(PaymentNotifications.drain()));
    return () => {
      sub.remove();
      cand.remove();
      app.remove();
    };
  }, [hydrated, ledger, ingest]);

  const fireSim = useCallback(
    (id: string) => {
      const ev = SIM_EVENTS.find((e) => e.id === id);
      const sig = ev?.make(ledger, simLast.current);
      if (!sig) {
        showToast({ text: '먼저 카드 결제 이벤트를 발생시켜 주세요' });
        return;
      }
      ingest(sig);
    },
    [ingest, ledger, showToast],
  );

  const trips: TripSummary[] = useMemo(
    () =>
      [...ledgers.current].map(([id, t]) => ({ id, name: t.ledger.trip.name, startDate: t.ledger.trip.startDate, days: t.ledger.trip.days, utcOffsetMinutes: t.ledger.trip.utcOffsetMinutes, sample: t.sample, shared: !!t.remote })).sort((a, b) => (a.sample === b.sample ? b.startDate.localeCompare(a.startDate) : a.sample ? 1 : -1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tripsVersion, version],
  );

  const switchTrip = useCallback((id: string) => {
    if (!ledgers.current.has(id)) return;
    simLast.current = {};
    setActiveId(id);
    setVersion((v) => v + 1);
  }, []);

  const createTrip = useCallback(
    (input: Omit<NewTripInput, 'userId'>) => {
      const { trip, budget, itinerary } = buildTrip({ ...input, userId: ME });
      const l = new TripLedger({ trip, budget, itinerary, userId: ME, fx: sampleFxRates(trip.baseCurrency), now: realNow });
      ledgers.current.set(trip.tripId, { ledger: l, sample: false });
      setActiveId(trip.tripId);
      setTripsVersion((v) => v + 1);
      showToast({ text: `${trip.name} 여행을 만들었어요` });
      return l;
    },
    [showToast],
  );

  const deleteTrip = useCallback(
    (id: string) => {
      const t = ledgers.current.get(id);
      if (!t) return;
      ledgers.current.delete(id);
      if (activeId === id) setActiveId([...ledgers.current.keys()][0] ?? null);
      setTripsVersion((v) => v + 1);
      if (!ledgers.current.size) clearDeviceState().catch(() => {});
      showToast({ text: `${t.ledger.trip.name} 여행을 지웠어요` });
    },
    [activeId, showToast],
  );

  const addSampleTrip = useCallback(() => {
    simLast.current = {};
    ledgers.current.set(SAMPLE_ID, { ledger: makeSample(), sample: true });
    setActiveId(SAMPLE_ID);
    setTripsVersion((v) => v + 1);
    setVersion((v) => v + 1);
  }, []);

  /** 체험용 예시 여행을 처음 상태로. */
  const reset = useCallback(() => {
    addSampleTrip();
    showToast({ text: '예시 여행을 처음 상태로 돌렸습니다' });
  }, [addSampleTrip, showToast]);

  const value: AppState = {
    ledger,
    trips,
    activeTripId: activeId,
    hasTrips: trips.length > 0,
    switchTrip,
    ledgerOf: (id) => ledgers.current.get(id)?.ledger,
    createTrip,
    deleteTrip,
    addSampleTrip,
    share,
    remoteOf: (id) => (id ? ledgers.current.get(id)?.remote : undefined),
    syncStatusOf: (id) => (id ? share.status[id] : undefined),
    forecast,
    engine,
    replanner,
    connections,
    version,
    refresh: () => setVersion((v) => v + 1),
    toast,
    showToast,
    dismissToast,
    ingest,
    applyBooking,
    fireSim,
    reset,
    offline,
    setOffline,
    lastSyncedAt,
    hydrated,
    savedAt,
    auth,
    user,
    setUser,
    authChecked,
    guest,
    setGuest,
    alertCandidatesVersion,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider 밖에서 useApp 사용');
  return v;
}

export { won };
