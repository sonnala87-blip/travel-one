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
  createTokyoLedger,
  type Forecast,
  type IngestResult,
  type PaymentSignal,
  type TripLedger,
} from '@travel-one/core';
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
  fireSim: (id: string) => void;
  reset: () => void;
  offline: boolean;
  setOffline: (v: boolean) => void;
  lastSyncedAt: string;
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
  const engine = useMemo(() => new BudgetForecastEngine(), []);
  const replanner = useMemo(() => new ItineraryReplanner(engine), [engine]);
  const connections = useMemo(() => {
    const r = new ConnectionRegistry(createSecretStore(), ledger.userId, () => ledger.now());
    for (const c of SAMPLE_CONNECTORS) r.register(c);
    return r;
  }, [ledger]);
  const simLast = useRef<{ notif?: PaymentSignal }>({});
  const toastSeq = useRef(0);

  useEffect(() => ledger.subscribe(() => setVersion((v) => v + 1)), [ledger]);
  useEffect(() => {
    if (!offline) setLastSyncedAt(ledger.now());
  }, [version, offline, ledger]);

  const forecast = useMemo(() => engine.run(ledger), [engine, ledger, version]);

  const showToast = useCallback((t: Omit<Toast, 'id'>) => setToast({ ...t, id: ++toastSeq.current }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  const ingest = useCallback(
    (sig: PaymentSignal | PaymentSignal[]) => {
      const list = Array.isArray(sig) ? sig : [sig];
      const results = list.map((x) => ledger.ingest(x));
      const r = results[results.length - 1];
      const t = r.transaction;
      // 자동 등록 알림: '¥1,200 로손 시부야점 등록됨 · 식비'
      const text = t
        ? `${money(t.originalAmount, t.originalCurrency)} ${ledger.merchantOf(t)} ${ACTION_TEXT[r.action] ?? r.action}${r.action === 'created' ? ` · ${ledger.categoryOf(t)}` : ''}${results.length > 1 ? ` (${results.length}건)` : ''}`
        : (ACTION_TEXT[r.action] ?? r.action) + (r.reason ? ` · ${r.reason}` : '');
      showToast({ text, transactionId: t?.transactionId });
      setVersion((v) => v + 1);
      return results;
    },
    [ledger, showToast],
  );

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
    fireSim,
    reset,
    offline,
    setOffline,
    lastSyncedAt,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider 밖에서 useApp 사용');
  return v;
}

export { won };
