/**
 * 로그인 (이메일·비밀번호).
 *
 * - 비밀번호: scrypt (솔트 16바이트, N=16384, r=8, p=1) 해시만 저장. 비교는 timingSafeEqual.
 * - 액세스 토큰: HMAC-SHA256 서명 JWT, 15분. 서버는 서명과 만료만 확인한다.
 * - 리프레시 토큰: 32바이트 난수, 30일. DB에는 SHA-256 해시만 저장하고 쓸 때마다 새 토큰으로 바꾼다(rotation).
 *   이미 바꾼 토큰이 다시 오면 탈취로 보고 그 사용자의 모든 세션을 끊는다.
 * - 로그인 실패 5번이면 15분 잠금 (이메일 기준).
 * - 소셜 로그인(카카오·애플·구글): 제공자 토큰을 SocialVerifier로 확인하고 auth_identity로 사용자를 찾는다.
 *   같은 이메일의 기존 계정과 자동으로 합치지 않는다 (이메일로 로그인한 뒤 계정 화면에서 연결).
 * - 비밀번호 재설정: 6자리 코드를 메일로 보낸다. 15분, 5번 틀리면 무효, 코드 원문은 저장하지 않는다.
 *   가입 여부는 알려주지 않는다. 재설정하면 모든 기기에서 로그아웃된다.
 */
import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import type { Mailer } from './mailer.js';
import { SocialTokenError, SOCIAL_PROVIDERS, type SocialVerifier } from './social.js';
import type { SessionRecord, SocialProvider, Store, UserRecord } from './store.js';
import { EmailTakenError, IdentityTakenError } from './store.js';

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

function checkPassword(pw: string) {
  if (pw.length < 8 || pw.length > 128) throw new AuthError(400, 'weak_password', '비밀번호는 8자 이상이어야 합니다');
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
  /** 소셜 로그인 토큰 확인. 없으면 소셜 로그인을 받지 않는다 (501). */
  social?: SocialVerifier;
  /** 비밀번호 재설정 메일. 없으면 재설정을 받지 않는다 (503). */
  mailer?: Mailer;
}

export interface PublicUser {
  id: string;
  email: string | null;
  name: string;
  createdAt: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: PublicUser;
  /** 소셜 로그인으로 이번에 새로 가입했는지. */
  created?: boolean;
}

export interface LoginMethods {
  password: boolean;
  email: string | null;
  identities: Array<{ provider: SocialProvider; email: string | null; createdAt: string }>;
}

const PROVIDER_NAME: Record<SocialProvider, string> = { kakao: '카카오', apple: 'Apple', google: 'Google' };
const RESET_TTL_MS = 15 * 60_000;
const RESET_MAX_ATTEMPTS = 5;
const RESET_RESEND_MS = 60_000;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

export class AuthService {
  private readonly accessTtl: number;
  private readonly refreshTtlMs: number;
  private readonly now: () => string;
  private fails = new Map<string, { n: number; until: number }>();
  /** 재설정 메일 보낸 시각 (이메일 기준, 1분에 한 번). */
  private resetSentAt = new Map<string, number>();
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
    checkPassword(password);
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

  // ───────── 소셜 로그인 ─────────

  private async verifySocial(provider: string | undefined, token: string | undefined) {
    if (!SOCIAL_PROVIDERS.includes(provider as SocialProvider)) throw new AuthError(400, 'invalid_provider', '지원하지 않는 로그인입니다');
    const p = provider as SocialProvider;
    if (!this.opts.social) throw new AuthError(501, 'social_not_configured', `${PROVIDER_NAME[p]} 로그인은 아직 준비 중입니다`);
    if (!token || token.length > 8192) throw new AuthError(400, 'bad_request', '로그인 토큰이 필요합니다');
    try {
      return { provider: p, profile: await this.opts.social.verify(p, token) };
    } catch (e) {
      if (e instanceof SocialTokenError) throw new AuthError(401, 'invalid_social_token', `${PROVIDER_NAME[p]} 로그인을 확인하지 못했습니다. 다시 시도하세요`);
      throw e;
    }
  }

  /** 소셜 로그인: 연결된 계정이 있으면 로그인, 없으면 새로 가입. */
  async socialLogin(input: { provider?: string; token?: string; name?: string }): Promise<TokenPair> {
    const { provider, profile } = await this.verifySocial(input.provider, input.token);
    const linked = await this.store.identity(provider, profile.subject);
    if (linked) {
      const user = await this.store.userById(linked.userId);
      if (!user) throw new AuthError(401, 'invalid_credentials', '다시 로그인하세요');
      return this.issue(user);
    }
    const email = profile.emailVerified ? profile.email : null;
    if (email && (await this.store.userByEmail(email)))
      // 자동으로 합치지 않는다: 이메일로 로그인한 뒤 계정 화면에서 연결
      throw new AuthError(409, 'link_required', `이미 ${email}로 가입한 계정이 있어요. 이메일로 로그인한 뒤 계정 화면에서 ${PROVIDER_NAME[provider]}을(를) 연결하세요`);
    const name = String(input.name ?? '').trim().slice(0, 40) || profile.name || `${PROVIDER_NAME[provider]} 사용자`;
    const user: UserRecord = { id: `u_${randomBytes(8).toString('hex')}`, email, name, passwordHash: null, createdAt: this.now() };
    await this.store.createUser(user);
    try {
      await this.store.addIdentity({ provider, subject: profile.subject, userId: user.id, email, createdAt: this.now() });
    } catch (e) {
      // 같은 사람이 동시에 두 번 눌렀다: 먼저 만든 계정으로
      if (!(e instanceof IdentityTakenError)) throw e;
      const other = await this.store.identity(provider, profile.subject);
      const u = other && (await this.store.userById(other.userId));
      if (!u) throw e;
      return this.issue(u);
    }
    return { ...(await this.issue(user)), created: true };
  }

  async loginMethods(userId: string): Promise<LoginMethods> {
    const u = await this.store.userById(userId);
    const ids = await this.store.identitiesOf(userId);
    return { password: !!u?.passwordHash, email: u?.email ?? null, identities: ids.map((i) => ({ provider: i.provider, email: i.email, createdAt: i.createdAt })) };
  }

  /** 로그인한 계정에 소셜 로그인 연결. */
  async linkIdentity(userId: string, input: { provider?: string; token?: string }): Promise<LoginMethods> {
    const { provider, profile } = await this.verifySocial(input.provider, input.token);
    const linked = await this.store.identity(provider, profile.subject);
    if (linked && linked.userId !== userId) throw new AuthError(409, 'identity_taken', `이 ${PROVIDER_NAME[provider]} 계정은 다른 Travel One 계정에 연결돼 있어요`);
    if (!linked) {
      if ((await this.store.identitiesOf(userId)).some((i) => i.provider === provider)) throw new AuthError(409, 'already_linked', `이미 다른 ${PROVIDER_NAME[provider]} 계정이 연결돼 있어요. 연결을 끊고 다시 시도하세요`);
      await this.store.addIdentity({ provider, subject: profile.subject, userId, email: profile.emailVerified ? profile.email : null, createdAt: this.now() });
    }
    return this.loginMethods(userId);
  }

  /** 연결 끊기. 로그인할 방법이 하나도 안 남으면 막는다. */
  async unlinkIdentity(userId: string, provider: string): Promise<LoginMethods> {
    const m = await this.loginMethods(userId);
    if (!m.identities.some((i) => i.provider === provider)) throw new AuthError(404, 'not_linked', '연결돼 있지 않은 로그인입니다');
    const passwordLogin = m.password && !!m.email;
    if (!passwordLogin && m.identities.length <= 1) throw new AuthError(400, 'last_login_method', '로그인할 방법이 하나는 남아 있어야 해요. 이메일·비밀번호를 먼저 설정하거나 다른 로그인을 연결하세요');
    await this.store.removeIdentity(userId, provider as SocialProvider);
    return this.loginMethods(userId);
  }

  // ───────── 비밀번호 ─────────

  /** 재설정 코드 메일. 가입하지 않은 이메일이어도 똑같이 응답한다. */
  async forgotPassword(input: { email?: string }): Promise<void> {
    if (!this.opts.mailer) throw new AuthError(503, 'mail_not_configured', '지금은 비밀번호 재설정 메일을 보낼 수 없어요');
    const email = String(input.email ?? '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) throw new AuthError(400, 'invalid_email', '이메일 형식이 올바르지 않습니다');
    const t = Date.parse(this.now());
    const last = this.resetSentAt.get(email);
    if (last && t - last < RESET_RESEND_MS) throw new AuthError(429, 'too_many_requests', '잠시 뒤 다시 요청하세요');
    this.resetSentAt.set(email, t);
    const user = await this.store.userByEmail(email);
    if (!user) return;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.store.setPasswordReset(user.id, { userId: user.id, codeHash: sha256(`${user.id}:${code}`), expiresAt: new Date(t + RESET_TTL_MS).toISOString(), attempts: 0, createdAt: this.now() });
    await this.opts.mailer.send({
      to: email,
      subject: '[Travel One] 비밀번호 재설정 코드',
      text: `비밀번호 재설정 코드: ${code}\n\n앱의 ‘비밀번호를 잊었어요’ 화면에 15분 안에 넣어 주세요. 요청하지 않았다면 이 메일은 무시하세요.`,
    });
  }

  /** 코드로 새 비밀번호 설정 → 모든 기기 로그아웃 후 이 기기로 로그인. */
  async resetPassword(input: { email?: string; code?: string; newPassword?: string }): Promise<TokenPair> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const code = String(input.code ?? '').replace(/\D/g, '');
    const password = String(input.newPassword ?? '');
    checkPassword(password);
    const bad = () => new AuthError(400, 'invalid_code', '코드가 맞지 않거나 만료됐어요. 코드를 다시 받아 주세요');
    const user = await this.store.userByEmail(email);
    const rec = user && (await this.store.passwordReset(user.id));
    if (!user || !rec) throw bad();
    if (Date.parse(rec.expiresAt) <= Date.parse(this.now())) {
      await this.store.setPasswordReset(user.id, null);
      throw bad();
    }
    const want = Buffer.from(rec.codeHash);
    const got = Buffer.from(sha256(`${user.id}:${code}`));
    if (code.length !== 6 || !timingSafeEqual(want, got)) {
      const attempts = rec.attempts + 1;
      await this.store.setPasswordReset(user.id, attempts >= RESET_MAX_ATTEMPTS ? null : { ...rec, attempts });
      throw bad();
    }
    await this.store.setPasswordReset(user.id, null);
    await this.store.setPassword(user.id, await hashPassword(password));
    await this.store.revokeUserSessions(user.id, this.now());
    this.fails.delete(email);
    return this.issue(user);
  }

  /** 비밀번호 바꾸기 (소셜로만 가입했으면 처음 설정). 다른 기기는 로그아웃된다. */
  async changePassword(userId: string, input: { currentPassword?: string; newPassword?: string; email?: string }): Promise<TokenPair> {
    const user = await this.store.userById(userId);
    if (!user) throw new AuthError(401, 'unauthorized', '다시 로그인하세요');
    const password = String(input.newPassword ?? '');
    checkPassword(password);
    if (user.passwordHash) {
      if (!(await verifyPassword(String(input.currentPassword ?? ''), user.passwordHash))) throw new AuthError(401, 'wrong_password', '지금 비밀번호가 맞지 않아요');
    } else if (!user.email) {
      // 이메일 없이 소셜로만 가입: 비밀번호로 로그인하려면 이메일도 있어야 한다
      throw new AuthError(400, 'email_required', '비밀번호를 쓰려면 이메일이 있어야 해요. 지금은 소셜 로그인으로 계속 써 주세요');
    }
    await this.store.setPassword(user.id, await hashPassword(password));
    await this.store.revokeUserSessions(user.id, this.now());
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
