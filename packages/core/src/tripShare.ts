/**
 * 여행 공유: 휴대폰의 원장 ↔ 서버의 공유 여행.
 *
 * - 휴대폰 원장에서 나는 항상 'me'다. 서버에서는 실제 사용자 id(u_…)를 쓴다. 올리고 받을 때 서로 바꾼다.
 * - 서버가 공유 여행의 원본이다. 휴대폰은 마지막으로 받은 version을 기억하고, 바꾼 내용을 통째로 올린다(If-Match: version).
 * - 그사이 동행자가 먼저 올렸으면(409) 서버 것을 받아, 그동안 휴대폰에서 들어온 결제 신호만 다시 넣고 올린다.
 *   결제 신호는 같은 신호를 두 번 넣어도 하나만 남으므로 안전하다. 예산·일정 같은 다른 변경은 서버 것이 이긴다.
 */
import { TripLedger, type LedgerState } from './ledger.js';
import type { FxRateProvider } from './money.js';
import type { PaymentSignal } from './types.js';

/** 상태 안의 사용자 id를 바꾼다 (값이 정확히 같은 문자열만). */
export function remapIds(state: LedgerState, map: Record<string, string>): LedgerState {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return Object.prototype.hasOwnProperty.call(map, v) ? map[v] : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(state) as LedgerState;
}

/** 휴대폰 → 서버: 'me'를 실제 사용자 id로. */
export const toServerState = (state: LedgerState, userId: string, deviceId = 'me') => remapIds(state, { [deviceId]: userId });

/** 서버 → 휴대폰: 실제 사용자 id를 'me'로. 휴대폰의 수집 권한 설정은 그대로 둔다. */
export function toDeviceState(state: LedgerState, userId: string, local?: Pick<LedgerState, 'privacy'>, deviceId = 'me'): LedgerState {
  const s = remapIds(state, { [userId]: deviceId });
  if (local) s.privacy = structuredClone(local.privacy);
  return s;
}

/**
 * 충돌 뒤 다시 맞추기: 서버 상태 위에 휴대폰에서 들어온 결제 신호를 다시 넣는다.
 * 반환: 새 원장, 다시 넣은 신호 수.
 */
export function rebaseOnServer(server: LedgerState, outbox: PaymentSignal[], opts: { fx: FxRateProvider; now?: () => string }): { ledger: TripLedger; reapplied: number } {
  const ledger = TripLedger.fromState(server, opts);
  let reapplied = 0;
  for (const sig of outbox) {
    const r = ledger.ingest(sig);
    if (r.action !== 'dropped_duplicate_signal' && r.action !== 'ignored_no_consent') reapplied++;
  }
  return { ledger, reapplied };
}

const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 초대 코드 8자 (헷갈리는 0·O·1·I 빼고). rnd는 0~255 바이트 8개. */
export function inviteCode(rnd: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += CODE_ABC[rnd[i] % 32];
  return s;
}

export const normalizeInviteCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
