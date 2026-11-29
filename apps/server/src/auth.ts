/**
 * 로그인 (이메일·비밀번호).
 *
 * - 비밀번호: scrypt (솔트 16바이트, N=16384, r=8, p=1) 해시만 저장. 비교는 timingSafeEqual.
 * - 액세스 토큰: HMAC-SHA256 서명 JWT, 15분. 서버는 서명과 만료만 확인한다.
 * - 리프레시 토큰: 32바이트 난수, 30일. DB에는 SHA-256 해시만 저장하고 쓸 때마다 새 토큰으로 바꾼다(rotation).
 *   이미 바꾼 토큰이 다시 오면 탈취로 보고 그 사용자의 모든 세션을 끊는다.
 * - 로그인 실패 5번이면 15분 잠금 (이메일 기준).
 * 소셜 로그인(카카오·애플·구글)은 auth_identity 테이블로 붙인다 (다음 단계).
 */
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import type { SessionRecord, Store, UserRecord } from './store.js';
import { EmailTakenError } from './store.js';

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024;

function scrypt(pw: string, salt: Buffer, keylen: number, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(pw, salt, keylen, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, KEYLEN, N, R, P);
  return ['scrypt', N, R, P, salt.toString('base64url'), h.toString('base64url')].join('$');
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const got = await scrypt(pw, Buffer.from(salt, 'base64url'), expected.length, Number(n), Number(r), Number(p));
  return got.length === expected.length && timingSafeEqual(got, expected);
}

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export class AuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface AuthOptions {
  /** 액세스 토큰 서명 키 (32자 이상). 운영에서는 AUTH_SECRET 환경 변수로 넣는다. */
  secret: string;
  accessTtlSec?: number;
  refreshTtlDays?: number;
  now?: () => string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: PublicUser;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

export class AuthService {
  private readonly accessTtl: number;
  private readonly refreshTtlMs: number;
  private readonly now: () => string;
  private fails = new Map<string, { n: number; until: number }>();
  /** 없는 이메일로 로그인해도 해시 비교 시간을 똑같이 쓰기 위한 가짜 해시. */
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly store: Store,
    private readonly opts: AuthOptions,
  ) {
    if (!opts.secret || opts.secret.length < 32) throw new Error('AUTH_SECRET은 32자 이상이어야 합니다');
    this.accessTtl = opts.accessTtlSec ?? 15 * 60;
    this.refreshTtlMs = (opts.refreshTtlDays ?? 30) * 864e5;
    this.now = opts.now ?? (() => new Date().toISOString());
  }

  static publicUser(u: UserRecord): PublicUser {
    return { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt };
  }

  async signup(input: { email?: string; password?: string; name?: string }): Promise<TokenPair> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    const name = String(input.name ?? '').trim().slice(0, 40) || email.split('@')[0];
    if (!EMAIL.test(email) || email.length > 254) throw new AuthError(400, 'invalid_email', '이메일 형식이 올바르지 않습니다');
    if (password.length < 8 || password.length > 128) throw new AuthError(400, 'weak_password', '비밀번호는 8자 이상이어야 합니다');
    const user: UserRecord = { id: `u_${randomBytes(8).toString('hex')}`, email, name, passwordHash: await hashPassword(password), createdAt: this.now() };
    try {
      await this.store.createUser(user);
    } catch (e) {
      if (e instanceof EmailTakenError) throw new AuthError(409, 'email_taken', e.message);
      throw e;
    }
    return this.issue(user);
  }

  async login(input: { email?: string; password?: string }): Promise<TokenPair> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const t = Date.parse(this.now());
    const f = this.fails.get(email);
    if (f && f.until > t) throw new AuthError(429, 'too_many_attempts', '로그인 시도가 너무 많습니다. 15분 뒤 다시 시도하세요');
    const user = await this.store.userByEmail(email);
    const hash = user?.passwordHash ?? (await (this.dummyHash ??= hashPassword(randomBytes(16).toString('hex'))));
    const ok = await verifyPassword(String(input.password ?? ''), hash);
    if (!user || !ok) {
      const prev = f && f.until !== 0 && f.until <= t ? 0 : (f?.n ?? 0); // 잠금이 풀렸으면 다시 0부터
      const n = prev + 1;
      this.fails.set(email, { n, until: n >= MAX_FAILS ? t + LOCK_MS : 0 });
      // 가입 여부를 알려주지 않는다
      throw new AuthError(401, 'invalid_credentials', '이메일 또는 비밀번호가 맞지 않습니다');
    }
    this.fails.delete(email);
    return this.issue(user);
  }

  async refresh(refreshToken: string | undefined): Promise<TokenPair> {
    if (!refreshToken) throw new AuthError(400, 'bad_request', 'refreshToken이 필요합니다');
    const s = await this.store.sessionByRefreshHash(sha256(refreshToken));
    if (!s) throw new AuthError(401, 'invalid_refresh_token', '다시 로그인하세요');
    const t = this.now();
    if (s.revokedAt) {
      // 이미 새 토큰으로 바꾼 토큰이 다시 왔다 = 탈취 의심 → 이 사용자의 모든 세션 종료
      if (s.replacedBy) await this.store.revokeUserSessions(s.userId, t);
      throw new AuthError(401, 'invalid_refresh_token', '다시 로그인하세요');
    }
    if (Date.parse(s.expiresAt) <= Date.parse(t)) throw new AuthError(401, 'refresh_token_expired', '로그인이 만료되었습니다');
    const user = await this.store.userById(s.userId);
    if (!user) throw new AuthError(401, 'invalid_refresh_token', '다시 로그인하세요');
    return this.issue(user, s.id);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const s = await this.store.sessionByRefreshHash(sha256(refreshToken));
    if (s) await this.store.revokeSession(s.id, this.now());
  }

  async logoutAll(userId: string): Promise<number> {
    return this.store.revokeUserSessions(userId, this.now());
  }

  async user(userId: string): Promise<PublicUser | null> {
    const u = await this.store.userById(userId);
    return u ? AuthService.publicUser(u) : null;
  }

  /** 액세스 토큰 → userId. 서명이 틀리거나 만료면 null. */
  verifyAccess(token: string): string | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const sig = createHmac('sha256', this.opts.secret).update(`${parts[0]}.${parts[1]}`).digest();
    const got = Buffer.from(parts[2], 'base64url');
    if (got.length !== sig.length || !timingSafeEqual(got, sig)) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
      if (header.alg !== 'HS256' || claims.typ !== 'access' || typeof claims.sub !== 'string') return null;
      if (claims.exp * 1000 <= Date.parse(this.now())) return null;
      return claims.sub;
    } catch {
      return null;
    }
  }

  private signAccess(userId: string): string {
    const iat = Math.floor(Date.parse(this.now()) / 1000);
    const head = b64({ alg: 'HS256', typ: 'JWT' });
    const body = b64({ sub: userId, typ: 'access', iat, exp: iat + this.accessTtl, jti: randomBytes(8).toString('hex') });
    const sig = createHmac('sha256', this.opts.secret).update(`${head}.${body}`).digest('base64url');
    return `${head}.${body}.${sig}`;
  }

  private async issue(user: UserRecord, replaces?: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString('base64url');
    const t = this.now();
    const session: SessionRecord = {
      id: `s_${randomBytes(8).toString('hex')}`,
      userId: user.id,
      refreshHash: sha256(refreshToken),
      createdAt: t,
      expiresAt: new Date(Date.parse(t) + this.refreshTtlMs).toISOString(),
      revokedAt: null,
      replacedBy: null,
    };
    await this.store.createSession(session);
    if (replaces) await this.store.revokeSession(replaces, t, session.id);
    return { accessToken: this.signAccess(user.id), refreshToken, tokenType: 'Bearer', expiresIn: this.accessTtl, user: AuthService.publicUser(user) };
  }
}
