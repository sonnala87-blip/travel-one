/**
 * 기기 저장: 여행별 결제 원장과 계정 연결 기록을 이 휴대폰에 저장해 앱을 다시 켜도 그대로 보이게 한다.
 * - 원장: AsyncStorage (앱 전용 저장 공간. iOS 데이터 보호·Android 파일 암호화가 기기 잠금 기준으로 암호화)
 * - 비밀번호·토큰: 여기 저장하지 않는다. 보안 저장소(secureStore.ts)에만 있다.
 * 앱 자체 암호화(키는 보안 저장소)는 다음 단계.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LEDGER_STATE_VERSION, type LedgerState, type ServiceConnection } from '@travel-one/core';
import type { RemoteMeta } from './tripSync';

const KEY_V1 = 'travel-one/device-state/v1';
const KEY = 'travel-one/device-state/v2';

export interface StoredTrip {
  ledger: LedgerState;
  /** 체험용 예시 여행 (시계가 여행 2일차에 고정돼 있다). */
  sample?: boolean;
  /** 서버와 공유 중인 여행이면 동기화 정보. */
  remote?: RemoteMeta;
}

export interface DeviceState {
  savedAt: string;
  activeTripId: string | null;
  trips: Record<string, StoredTrip>;
  connections: ServiceConnection[];
}

interface DeviceStateV1 {
  savedAt: string;
  ledger: LedgerState;
  connections: ServiceConnection[];
}

const okLedger = (l: LedgerState | undefined) => l?.schemaVersion === LEDGER_STATE_VERSION;

export async function loadDeviceState(): Promise<DeviceState | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as DeviceState;
      const trips = Object.fromEntries(Object.entries(s.trips ?? {}).filter(([, t]) => okLedger(t.ledger)));
      return { ...s, trips, activeTripId: s.activeTripId && trips[s.activeTripId] ? s.activeTripId : (Object.keys(trips)[0] ?? null) };
    }
    // 예전 형식 (여행 하나) → 새 형식
    const old = await AsyncStorage.getItem(KEY_V1);
    if (!old) return null;
    const v1 = JSON.parse(old) as DeviceStateV1;
    if (!okLedger(v1.ledger)) return null;
    const id = v1.ledger.trip.tripId;
    return { savedAt: v1.savedAt, activeTripId: id, trips: { [id]: { ledger: v1.ledger, sample: id === 'trip-tokyo' } }, connections: v1.connections ?? [] };
  } catch {
    return null;
  }
}

export async function saveDeviceState(s: DeviceState): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(s));
  await AsyncStorage.removeItem(KEY_V1);
}

export async function clearDeviceState(): Promise<void> {
  await AsyncStorage.multiRemove([KEY, KEY_V1]);
}
