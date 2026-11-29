/**
 * 앱 상태: 기기 안의 결제 원장(TripLedger)을 그대로 쓴다 (오프라인 우선).
 * 1단계에서 서버 동기화(SyncQueue → /api/v1)와 로컬 암호화 저장을 붙인다.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  BudgetForecastEngine,
  ConnectionRegistry,
  ItineraryReplanner,
  SAMPLE_CONNECTORS,
  TripLedger,
  createTokyoLedger,
  type Forecast,
  type IngestResult,
  type PaymentSignal,
  type ServiceConnection,
  type ParsedBookingEmail,
} from '@travel-one/core';
import { AuthClient, type User } from './api';
import { clearDeviceState, loadDeviceState, saveDeviceState } from './persist';
import { AppState as RNAppState } from 'react-native';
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

interface AppState {
  ledger: TripLedger;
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

function makeLedger() {
  return createTokyoLedger({ seed: true });
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ledger, setLedger] = useState<TripLedger>(makeLedger);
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
  const pendingConnections = useRef<ServiceConnection[] | null>(null);
  const [alertCandidatesVersion, setAlertCandidatesVersion] = useState(0);
  const engine = useMemo(() => new BudgetForecastEngine(), []);
  const replanner = useMemo(() => new ItineraryReplanner(engine), [engine]);
  const connections = useMemo(() => {
    const r = new ConnectionRegistry(createSecretStore(), ledger.userId, () => ledger.now());
    for (const c of SAMPLE_CONNECTORS) r.register(c);
    if (pendingConnections.current) {
      r.restore(pendingConnections.current);
      pendingConnections.current = null;
    }
    return r;
  }, [ledger]);

  // 앱을 켜면: 기기에 저장된 원장·연결 기록 불러오기 + 저장된 로그인으로 자동 로그인
  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await loadDeviceState();
      if (alive && s) {
        try {
          const base = createTokyoLedger();
          const restored = TripLedger.fromState(s.ledger, { fx: base.fx, now: () => base.now() });
          pendingConnections.current = s.connections;
          setLedger(restored);
          setSavedAt(s.savedAt);
        } catch {
          /* 형식이 맞지 않으면 처음 상태로 */
        }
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

  // 바뀔 때마다 기기에 저장 (짧게 모아서)
  useEffect(() => {
    if (!hydrated) return;
    const h = setTimeout(() => {
      const at = new Date().toISOString();
      saveDeviceState({ savedAt: at, ledger: ledger.exportState(), connections: connections.list() })
        .then(() => setSavedAt(at))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(h);
  }, [hydrated, ledger, connections, version]);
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
        ? `${money(t.originalAmount, t.originalCurrency)} ${ledger.merchantOf(t)} ${ACTION_TEXT[r.action] ?? r.action}${r.action === 'created' ? ` · ${ledger.categoryOf(t)}` : ''}${results.length > 1 ? ` (${results.length}건)` : ''}`
        : (ACTION_TEXT[r.action] ?? r.action) + (r.reason ? ` · ${r.reason}` : '');
      showToast({ text, transactionId: t?.transactionId });
    },
    [ledger, showToast],
  );

  const ingest = useCallback(
    (sig: PaymentSignal | PaymentSignal[]) => {
      const list = Array.isArray(sig) ? sig : [sig];
      const results = list.map((x) => ledger.ingest(x));
      toastFor(results);
      setVersion((v) => v + 1);
      return results;
    },
    [ledger, toastFor],
  );

  /** 예약 메일에서 읽은 예약 넣기: 확정 → 결제, 취소 → 취소, 후불 → 결제 예정 금액. */
  const applyBooking = useCallback(
    (p: ParsedBookingEmail) => {
      const r = ledger.applyBooking(p);
      if (r.kind === 'signal') toastFor([r.result]);
      else if (r.kind === 'scheduled') showToast({ text: `결제 예정 ${money(r.scheduled.amount, ledger.trip.baseCurrency)} ${r.scheduled.title} 추가됨` });
      else showToast({ text: r.reason });
      setVersion((v) => v + 1);
      return r;
    },
    [ledger, toastFor, showToast],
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

  const reset = useCallback(() => {
    const l = makeLedger();
    simLast.current = {};
    clearDeviceState().catch(() => {});
    setLedger(l);
    setVersion((v) => v + 1);
    showToast({ text: '처음 상태로 돌렸습니다' });
  }, [showToast]);

  const value: AppState = {
    ledger,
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
