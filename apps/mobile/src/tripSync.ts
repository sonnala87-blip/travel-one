/**
 * 공유 여행 동기화: 휴대폰 원장 ↔ 서버.
 *
 * - 공유한 여행은 바뀌면 몇 초 뒤, 그리고 15초마다·앱을 다시 열 때 서버와 맞춘다.
 * - 휴대폰에서 바뀐 게 있으면 통째로 올린다(If-Match: 마지막 version). 없으면 서버에서 새 것을 받는다.
 * - 그사이 동행자가 먼저 올렸으면(409) 서버 것을 받고, 그동안 휴대폰에 들어온 결제만 다시 넣어 올린다.
 *   예산·일정 같은 다른 변경은 서버 것이 이긴다 (그때는 알려 준다).
 * - 서버에 닿지 않으면 휴대폰에서 계속 쓰고, 연결되면 다시 맞춘다.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { AppState as RNAppState } from 'react-native';
import { TripLedger, fnv1a, rebaseOnServer, sampleFxRates, toDeviceState, toServerState, type LedgerState, type PaymentSignal } from '@travel-one/core';
import { ApiError, tripsApi, type AuthClient, type User } from './api';

export interface RemoteMeta {
  /** 마지막으로 서버와 맞춘 version. */
  version: number;
  /** 그때의 원장 지문 (휴대폰에서 바뀌었는지 보려고). */
  syncedHash: string;
  /** 마지막으로 맞춘 뒤 휴대폰에 들어온 결제 신호 (충돌 때 다시 넣는다). */
  outbox: PaymentSignal[];
  /** 초대로 들어온 사용자 (서버 id). */
  joined: string[];
  syncedAt?: string;
}

export interface TripEntry {
  ledger: TripLedger;
  sample: boolean;
  remote?: RemoteMeta;
}

export type SyncState = { state: 'synced' | 'syncing' | 'offline' | 'error'; at?: string; message?: string };

const realNow = () => new Date().toISOString();
export const ledgerHash = (l: TripLedger) => fnv1a(JSON.stringify(l.exportState()));
const fromServer = (state: LedgerState, userId: string, local?: LedgerState) => TripLedger.fromState(toDeviceState(state, userId, local), { fx: sampleFxRates(), now: realNow });

interface Deps {
  ledgers: MutableRefObject<Map<string, TripEntry>>;
  activeId: string | null;
  setActiveId: (id: string) => void;
  auth: AuthClient;
  user: User | null;
  /** 여행 목록·원장이 바뀌었을 때 (다시 그리고 저장). */
  changed: () => void;
  notify: (text: string) => void;
  /** 원장이 바뀔 때마다 바뀌는 값 (바뀐 뒤 잠깐 있다가 올리기). */
  version: number;
}

export function useTripSync({ ledgers, activeId, setActiveId, auth, user, changed, notify, version }: Deps) {
  const [status, setStatus] = useState<Record<string, SyncState>>({});
  const inFlight = useRef(new Set<string>());
  const set = (id: string, s: SyncState) => setStatus((p) => ({ ...p, [id]: s }));

  const replace = (id: string, e: TripEntry, ledger: TripLedger, meta: Partial<RemoteMeta>) => {
    const remote = { ...e.remote!, ...meta };
    ledgers.current.set(id, { ...e, ledger, remote: { ...remote, syncedHash: ledgerHash(ledger) } });
  };

  const sync = useCallback(
    async (id: string, opts: { quiet?: boolean } = {}) => {
      const e = ledgers.current.get(id);
      if (!user || !e?.remote || inFlight.current.has(id)) return;
      inFlight.current.add(id);
      set(id, { state: 'syncing' });
      try {
        const local = e.ledger.exportState();
        const dirty = fnv1a(JSON.stringify(local)) !== e.remote.syncedHash;
        if (dirty) {
          try {
            const { version: v } = await tripsApi.putState(auth, id, toServerState(local, user.id), e.remote.version);
            ledgers.current.set(id, { ...e, remote: { ...e.remote, version: v, outbox: [], syncedHash: fnv1a(JSON.stringify(local)), syncedAt: realNow() } });
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 409 && err.data?.state)) throw err;
            // 동행자가 먼저 올림: 서버 것 위에 내 결제만 다시 넣고 올린다
            const { ledger: rebased, reapplied } = rebaseOnServer(toDeviceState(err.data.state, user.id, local), e.remote.outbox, { fx: sampleFxRates(), now: realNow });
            const { version: v } = await tripsApi.putState(auth, id, toServerState(rebased.exportState(), user.id), err.data.version);
            replace(id, e, rebased, { version: v, outbox: [], syncedAt: realNow() });
            notify(`동행자가 먼저 바꾼 내용을 받아 합쳤어요${reapplied ? ` (내 결제 ${reapplied}건 다시 반영)` : ''}. 예산·일정을 바꿨다면 다시 확인해 주세요`);
          }
        } else {
          const got = await tripsApi.getState(auth, id, e.remote.version);
          if (got) replace(id, e, fromServer(got.state, user.id, local), { version: got.version, joined: got.joined, syncedAt: realNow() });
          else e.remote.syncedAt = realNow();
          // 바뀐 게 없으면(304) 다시 그리지 않는다 (다시 그리면 또 동기화가 돌기 때문)
          if (!got) {
            set(id, { state: 'synced', at: realNow() });
            return;
          }
        }
        set(id, { state: 'synced', at: realNow() });
        changed();
      } catch (err) {
        const offline = err instanceof ApiError && err.status === 0;
        set(id, offline ? { state: 'offline' } : { state: 'error', message: err instanceof Error ? err.message : '동기화하지 못했어요' });
        if (!opts.quiet && !offline) notify(err instanceof Error ? err.message : '동기화하지 못했어요');
      } finally {
        inFlight.current.delete(id);
      }
    },
    [auth, user, ledgers, changed, notify],
  );

  /** 결제 신호가 들어왔을 때 (충돌 때 다시 넣으려고 모아 둔다). */
  const noteSignals = useCallback(
    (id: string | null, sigs: PaymentSignal[]) => {
      const e = id ? ledgers.current.get(id) : undefined;
      if (e?.remote) e.remote.outbox = [...e.remote.outbox, ...sigs].slice(-500);
    },
    [ledgers],
  );

  /** 여행을 서버에 올려 공유를 시작한다. */
  const shareTrip = useCallback(
    async (id: string) => {
      const e = ledgers.current.get(id);
      if (!user) throw new Error('로그인해야 공유할 수 있어요');
      if (!e || e.sample) throw new Error('예시 여행은 공유할 수 없어요');
      if (e.remote) return;
      const { version: v } = await tripsApi.putState(auth, id, toServerState(e.ledger.exportState(), user.id));
      ledgers.current.set(id, { ...e, remote: { version: v, syncedHash: ledgerHash(e.ledger), outbox: [], joined: [], syncedAt: realNow() } });
      set(id, { state: 'synced', at: realNow() });
      changed();
    },
    [auth, user, ledgers, changed],
  );

  const download = async (tripId: string) => {
    const got = await tripsApi.getState(auth, tripId);
    if (!got || !user) throw new Error('여행을 받지 못했어요');
    const l = fromServer(got.state, user.id);
    ledgers.current.set(tripId, { ledger: l, sample: false, remote: { version: got.version, syncedHash: ledgerHash(l), outbox: [], joined: got.joined, syncedAt: realNow() } });
    set(tripId, { state: 'synced', at: realNow() });
  };

  /** 초대 코드로 들어가 여행을 받는다. */
  const joinByCode = useCallback(
    async (code: string) => {
      if (!user) throw new Error('로그인해야 참여할 수 있어요');
      const { tripId } = await tripsApi.acceptInvite(auth, code);
      await download(tripId);
      setActiveId(tripId);
      changed();
      return ledgers.current.get(tripId)!.ledger.trip.name;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [auth, user, changed, setActiveId],
  );

  /** 다른 휴대폰에서 공유했거나 참여한 여행 중 이 휴대폰에 없는 것을 받는다. */
  const fetchShared = useCallback(async () => {
    if (!user) return 0;
    const { trips } = await tripsApi.myTrips(auth);
    let n = 0;
    for (const t of trips)
      if (!ledgers.current.has(t.tripId)) {
        await download(t.tripId);
        n++;
      }
    if (n) changed();
    return n;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, user, changed]);

  // 보고 있는 공유 여행: 바뀌면 2초 뒤, 그리고 15초마다, 앱을 다시 열 때
  const activeRemote = !!(activeId && ledgers.current.get(activeId)?.remote);
  useEffect(() => {
    if (!user || !activeId || !activeRemote) return;
    const h = setTimeout(() => sync(activeId, { quiet: true }), 2000);
    return () => clearTimeout(h);
  }, [user, activeId, activeRemote, version, sync]);
  useEffect(() => {
    if (!user || !activeId || !activeRemote) return;
    const iv = setInterval(() => sync(activeId, { quiet: true }), 15_000);
    const sub = RNAppState.addEventListener('change', (st) => st === 'active' && sync(activeId, { quiet: true }));
    return () => {
      clearInterval(iv);
      sub.remove();
    };
  }, [user, activeId, activeRemote, sync]);

  return { status, sync, noteSignals, shareTrip, joinByCode, fetchShared, createInvite: (id: string, memberId: string | null) => tripsApi.createInvite(auth, id, memberId), peekInvite: (code: string) => tripsApi.peekInvite(auth, code) };
}
