/**
 * 서버 로그인. 액세스 토큰(15분)은 메모리에만, 리프레시 토큰(30일)은 휴대폰 보안 저장소에만 둔다.
 * 웹 미리보기는 보안 저장소가 없어 새로고침하면 다시 로그인한다.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1').replace(/\/$/, '');
const REFRESH_KEY = 'travel-one.refresh-token';

export interface User {
  id: string;
  email: string;
  name: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let memRefresh: string | null = null;
const secure = {
  get: () => (Platform.OS === 'web' ? Promise.resolve(memRefresh) : SecureStore.getItemAsync(REFRESH_KEY)),
  set: (v: string) => (Platform.OS === 'web' ? ((memRefresh = v), Promise.resolve()) : SecureStore.setItemAsync(REFRESH_KEY, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })),
  clear: () => (Platform.OS === 'web' ? ((memRefresh = null), Promise.resolve()) : SecureStore.deleteItemAsync(REFRESH_KEY)),
};

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), 'idempotency-key': `${Date.now()}-${Math.random().toString(36).slice(2)}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? '요청을 처리하지 못했어요');
  return data as T;
}

interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: User;
}

export class AuthClient {
  private access: string | null = null;
  private accessExp = 0;
  user: User | null = null;

  private async keep(p: TokenPair): Promise<User> {
    this.access = p.accessToken;
    this.accessExp = Date.now() + (p.expiresIn - 30) * 1000;
    this.user = p.user;
    await secure.set(p.refreshToken);
    return p.user;
  }

  signup(email: string, password: string, name: string) {
    return post<TokenPair>('/auth/signup', { email, password, name }).then((p) => this.keep(p));
  }

  login(email: string, password: string) {
    return post<TokenPair>('/auth/login', { email, password }).then((p) => this.keep(p));
  }

  /**
   * 앱을 켤 때: 저장된 리프레시 토큰으로 조용히 다시 로그인.
   * 'offline' = 로그인 정보는 있는데 서버에 닿지 않음 (기기 데이터로 계속 쓰게 한다).
   */
  async resume(): Promise<User | null | 'offline'> {
    const rt = await secure.get();
    if (!rt) return null;
    try {
      return await this.keep(await post<TokenPair>('/auth/refresh', { refreshToken: rt }));
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) return 'offline';
      if (e instanceof ApiError && e.status === 401) await secure.clear();
      return null;
    }
  }

  /** 요청에 쓸 액세스 토큰 (만료가 가까우면 새로 받음). */
  async token(): Promise<string | null> {
    if (this.access && Date.now() < this.accessExp) return this.access;
    const r = await this.resume();
    return r && r !== 'offline' ? this.access : null;
  }

  async logout(): Promise<void> {
    const rt = await secure.get();
    this.access = null;
    this.user = null;
    await secure.clear();
    if (rt) await post('/auth/logout', { refreshToken: rt }).catch(() => {});
  }

  async logoutEverywhere(): Promise<void> {
    const t = await this.token();
    if (t) await post('/me/logout-all', {}, t).catch(() => {});
    await this.logout();
  }
}
