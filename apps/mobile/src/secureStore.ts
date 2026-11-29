import { InMemorySecretStore, type SecretStore } from '@travel-one/core';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * 비밀번호·토큰 보관: iOS Keychain / Android Keystore (expo-secure-store).
 * 웹 미리보기에는 보안 저장소가 없어 메모리에만 두고, 새로고침하면 사라진다.
 */
export function createSecretStore(): SecretStore {
  if (Platform.OS === 'web') return new InMemorySecretStore();
  const key = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');
  return {
    put: (k, v) => SecureStore.setItemAsync(key(k), v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    get: (k) => SecureStore.getItemAsync(key(k)),
    delete: (k) => SecureStore.deleteItemAsync(key(k)),
  };
}
