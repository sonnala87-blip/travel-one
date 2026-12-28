/**
 * 서버 로그인. 액세스 토큰(15분)은 메모리에만, 리프레시 토큰(30일)은 휴대폰 보안 저장소에만 둔다.
 * 웹 미리보기는 보안 저장소가 없어 새로고침하면 다시 로그인한다.
 */
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { LedgerState, ParsedBookingEmail } from '@travel-one/core';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1').replace(/\/$/, '');
const REFRESH_KEY = 'travel-one.refresh-token';

export interface User {
  id: string;
  /** 소셜 로그인으로만 가입해 이메일이 없으면 null. */
  email: string | null;
  name: string;
}

export type SocialProvider = 'kakao' | 'apple' | 'google';

export interface LoginMethods {
  password: boolean;
  email: string | null;
  identities: Array<{ provider: SocialProvider; email: string | null; createdAt: string }>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 응답 본문 (예: 409 충돌 때 서버 상태). */
    readonly data?: any,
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

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

async function call<T>(method: Method, path: string, body: unknown, token?: string, extra: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(method !== 'GET' ? { 'idempotency-key': `${Date.now()}-${Math.random().toString(36).slice(2)}` } : {}),
        ...extra,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요');
  }
  if (res.status === 204 || res.status === 304) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? '요청을 처리하지 못했어요', data);
  return data as T;
}

const post = <T>(path: string, body: unknown, token?: string) => call<T>('POST', path, body, token);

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

  /** 소셜 로그인: 제공자 SDK에서 받은 토큰을 서버가 확인한다 (처음이면 가입). */
  social(provider: SocialProvider, token: string, name?: string) {
    return post<TokenPair>('/auth/social', { provider, token, name }).then((p) => this.keep(p));
  }

  /** 비밀번호 재설정 코드 메일 (가입 여부와 상관없이 같은 응답). */
  forgotPassword(email: string) {
    return post<{ sent: boolean }>('/auth/password/forgot', { email });
  }

  /** 코드로 새 비밀번호 → 다른 기기는 로그아웃되고 이 기기로 로그인. */
  resetPassword(email: string, code: string, newPassword: string) {
    return post<TokenPair>('/auth/password/reset', { email, code, newPassword }).then((p) => this.keep(p));
  }

  /** 비밀번호 바꾸기 (소셜로만 가입했으면 처음 설정). 다른 기기는 로그아웃된다. */
  async changePassword(currentPassword: string | undefined, newPassword: string) {
    const t = await this.token();
    if (!t) throw new ApiError(401, 'unauthorized', '로그인이 필요해요');
    return this.keep(await post<TokenPair>('/auth/password/change', { currentPassword, newPassword }, t));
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

  /** 로그인한 사용자로 요청. 로그인이 끊겼으면 401 ApiError. */
  async request<T>(method: Method, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const t = await this.token();
    if (!t) throw new ApiError(401, 'unauthorized', '로그인이 필요해요');
    return call<T>(method, path, body, t, headers);
  }

  async logout(): Promise<void> {
    const rt = await secure.get();
    this.access = null;
    this.user = null;
    await secure.clear();
    if (rt) await post('/auth/logout', { refreshToken: rt }).catch(() => {});
  }

  /** 계정 삭제 (서버의 계정·설정·혼자 쓰던 여행을 지운다). 끝나면 이 휴대폰에서도 로그아웃. */
  async deleteAccount(): Promise<{ deletedTrips: number; leftSharedTrips: number }> {
    const r = await this.request<{ deletedTrips: number; leftSharedTrips: number }>('DELETE', '/me', { confirm: 'DELETE' });
    this.access = null;
    this.user = null;
    await secure.clear();
    return r;
  }

  async logoutEverywhere(): Promise<void> {
    const t = await this.token();
    if (t) await post('/me/logout-all', {}, t).catch(() => {});
    await this.logout();
  }
}

export const loginApi = {
  methods: (a: AuthClient) => a.request<LoginMethods>('GET', '/me/login-methods'),
  link: (a: AuthClient, provider: SocialProvider, token: string) => a.request<LoginMethods>('POST', '/me/identities', { provider, token }),
  unlink: (a: AuthClient, provider: SocialProvider) => a.request<LoginMethods>('DELETE', `/me/identities/${provider}`),
};

// ───────── 예약 메일 전달 주소 ─────────

export interface InboxItem {
  id: string;
  receivedAt: string;
  booking?: ParsedBookingEmail;
  /** Gmail 자동 전달 확인 코드. */
  forwardingCode?: string;
}

export interface Inbox {
  /** 서버에 메일 받기가 설정돼 있는지. */
  enabled: boolean;
  address: string | null;
  items: InboxItem[];
}

export const inboxApi = {
  get: (a: AuthClient) => a.request<Inbox>('GET', '/me/inbox'),
  createAddress: (a: AuthClient) => a.request<{ address: string }>('POST', '/me/inbox/address', {}),
  removeAddress: (a: AuthClient) => a.request<void>('DELETE', '/me/inbox/address'),
  remove: (a: AuthClient, id: string) => a.request<void>('DELETE', `/me/inbox/${encodeURIComponent(id)}`),
};

// ───────── 여행 공유 ─────────

export interface ServerTripState {
  version: number;
  state: LedgerState;
  /** 초대 코드로 들어온 사용자 id. */
  joined: string[];
}

export interface InviteInfo {
  code: string;
  memberId: string | null;
  expiresAt: string;
}

export interface InvitePeek {
  tripId: string;
  name: string;
  startDate: string;
  days: number;
  invitedBy: string;
  memberName: string | null;
  members: number;
}

export const tripsApi = {
  /** 바뀐 게 없으면(304) undefined. */
  getState: (a: AuthClient, tripId: string, knownVersion?: number) =>
    a.request<ServerTripState | undefined>('GET', `/trips/${encodeURIComponent(tripId)}/state`, undefined, knownVersion != null ? { 'if-none-match': `"${knownVersion}"` } : {}),
  /** version: 마지막으로 받은 서버 version (처음 올릴 때는 없음). 충돌이면 ApiError(409, data.state·data.version). */
  putState: (a: AuthClient, tripId: string, state: LedgerState, version?: number) =>
    a.request<{ version: number }>('PUT', `/trips/${encodeURIComponent(tripId)}/state`, { state }, version != null ? { 'if-match': String(version) } : {}),
  createInvite: (a: AuthClient, tripId: string, memberId: string | null) => a.request<InviteInfo>('POST', `/trips/${encodeURIComponent(tripId)}/invites`, { memberId }),
  peekInvite: (a: AuthClient, code: string) => a.request<InvitePeek>('GET', `/invites/${encodeURIComponent(code)}`),
  acceptInvite: (a: AuthClient, code: string) => a.request<{ tripId: string; joined: boolean }>('POST', `/invites/${encodeURIComponent(code)}/accept`, {}),
  myTrips: (a: AuthClient) => a.request<{ trips: Array<{ tripId: string; name: string; startDate: string; days: number }> }>('GET', '/me'),
};

// ───────── 여행 돌아보기 · 내 계획 설정 ─────────

export const recapApi = {
  /** 돌아보기 저장 (사진은 보내지 않는다). anon: 익명 통계에 쓸 값 (동의했을 때만). */
  put: (a: AuthClient, tripId: string, recap: object) => a.request<unknown>('PUT', `/trips/${encodeURIComponent(tripId)}/recap`, recap),
  putPlanPrefs: (a: AuthClient, prefs: object) => a.request<unknown>('PUT', '/me/plan-prefs', prefs),
};
