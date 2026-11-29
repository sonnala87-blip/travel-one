/**
 * 기기 저장: 결제 원장과 계정 연결 기록을 이 휴대폰에 저장해 앱을 다시 켜도 그대로 보이게 한다.
 * - 원장: AsyncStorage (앱 전용 저장 공간. iOS 데이터 보호·Android 파일 암호화가 기기 잠금 기준으로 암호화)
 * - 비밀번호·토큰: 여기 저장하지 않는다. 보안 저장소(secureStore.ts)에만 있다.
 * 앱 자체 암호화(키는 보안 저장소)는 다음 단계.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LEDGER_STATE_VERSION, type LedgerState, type ServiceConnection } from '@travel-one/core';

const KEY = 'travel-one/device-state/v1';

export interface DeviceState {
  savedAt: string;
  ledger: LedgerState;
  connections: ServiceConnection[];
}

export async function loadDeviceState(): Promise<DeviceState | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as DeviceState;
    return s.ledger?.schemaVersion === LEDGER_STATE_VERSION ? s : null;
  } catch {
    return null;
  }
}

export async function saveDeviceState(s: DeviceState): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(s));
}

export async function clearDeviceState(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
