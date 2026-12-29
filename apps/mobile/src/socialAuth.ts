/**
 * 소셜 로그인 토큰 받기 (카카오·애플·구글).
 *
 * 실제로는 각 제공자 SDK(카카오 SDK, Sign in with Apple, Google Sign-In)로 토큰을 받아 서버에 보낸다.
 * 제공자 연결은 연동 단계에서 붙인다. 지금은 개발 빌드에서만 테스트용 토큰을 만든다:
 * 이 기기에서 제공자마다 무작위 사용자 번호를 하나 만들어 두고 계속 쓴다 (같은 기기 = 같은 테스트 계정).
 * 제공자 토큰은 서버에 저장되지 않고, 앱도 보관하지 않는다.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { SocialProvider } from './api';

export const SOCIAL_MOCK = (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_SOCIAL_MOCK === '1';

/** 소셜 로그인을 화면에 보일지. 제공자 SDK를 붙이기 전 출시 앱에서는 눌러도 안 되므로 숨긴다. */
export const SOCIAL_ENABLED = SOCIAL_MOCK;

export const PROVIDERS: Array<{ id: SocialProvider; name: string; title: string; bg: string; fg: string; border?: string }> = [
  { id: 'kakao', name: '카카오', title: '카카오로 계속하기', bg: '#FEE500', fg: '#191919' },
  { id: 'apple', name: 'Apple', title: 'Apple로 계속하기', bg: '#000000', fg: '#FFFFFF' },
  { id: 'google', name: 'Google', title: 'Google로 계속하기', bg: '#FFFFFF', fg: '#1F1F1F', border: '#747775' },
];

export const providerName = (p: SocialProvider) => PROVIDERS.find((x) => x.id === p)?.name ?? p;

const key = (p: SocialProvider) => `travel-one.mock-social.${p}`;
const mem = new Map<string, string>();
const store = {
  get: async (k: string) => {
    if (Platform.OS !== 'web') return SecureStore.getItemAsync(k);
    try {
      return globalThis.localStorage?.getItem(k) ?? mem.get(k) ?? null;
    } catch {
      return mem.get(k) ?? null;
    }
  },
  set: async (k: string, v: string) => {
    if (Platform.OS !== 'web') return SecureStore.setItemAsync(k, v);
    mem.set(k, v);
    try {
      globalThis.localStorage?.setItem(k, v);
    } catch {
      /* 저장 못 하면 이번 실행에서만 */
    }
  },
};

const b64url = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** 제공자 토큰. 실제 연결 전 운영 빌드에서는 '준비 중' 오류. */
export async function providerToken(p: SocialProvider): Promise<string> {
  if (!SOCIAL_MOCK) throw new Error(`${providerName(p)} 로그인은 곧 열려요. 지금은 이메일로 가입해 주세요`);
  let sub = await store.get(key(p));
  if (!sub) {
    sub = `test-${p}-${Math.random().toString(36).slice(2, 12)}`;
    await store.set(key(p), sub);
  }
  return `mock:${b64url(JSON.stringify({ sub }))}`;
}
