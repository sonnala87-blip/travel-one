/**
 * 서비스 연결 레지스트리 (MCP 서버를 등록하듯 여행 관련 사이트·서비스 계정을 미리 연결).
 *
 * Travel One은 각 사이트·서비스로 가는 연결의 편의만 제공한다. 결제·환불·예약 변경은
 * 사용자가 해당 사이트에서 직접 한다 (refundGuide 참조).
 *
 * 로그인 연동 원칙 (사용자 결정, 2026-11-29):
 *   1. OAuth 2.0 (PKCE) 가 가능하면 항상 그것을 쓴다. 앱은 비밀번호를 보지 않는다.
 *   2. 다음은 사이트가 발급한 API 토큰 / 앱 비밀번호.
 *   3. 둘 다 없을 때만 아이디·비밀번호를 받되, 기기 보안 저장소(iOS Keychain / Android Keystore)에만
 *      두고 서버로 보내지 않는다. 서버에는 연결 메타데이터와 불투명한 참조(secretRef)만 있다.
 *   4. 카드사·은행 계정도 연결한다 (사용자 결정, 2026-11-29). 공식 연동(마이데이터 등 OAuth·토큰)을
 *      먼저 쓰고, 공식 연동이 없을 때만 아이디·비밀번호를 기기 보안 저장소에 둔다. 이때는 사용자의
 *      명시적 동의(acknowledgedFinancialRisk)가 있어야 한다. 전체 카드번호·CVC·카드 비밀번호는
 *      여전히 어떤 경로로도 받지 않는다 (PiiRedactor).
 */

import type { Transaction } from './types.js';

export type ServiceKind = 'booking_platform' | 'airline' | 'hotel' | 'transport' | 'activity' | 'payment_app' | 'email' | 'card_issuer' | 'bank' | 'other';

/** 선호 순서대로: oauth2 > api_token > password. link_only는 로그인 없이 바로가기만. */
export type AuthMethod = 'oauth2' | 'api_token' | 'password' | 'link_only';

export const AUTH_PREFERENCE: readonly AuthMethod[] = ['oauth2', 'api_token', 'password', 'link_only'];

export const FINANCIAL_KINDS: readonly ServiceKind[] = ['card_issuer', 'bank'];

export type ConnectorCapability = 'import_bookings' | 'import_receipts' | 'import_emails' | 'refund_portal' | 'manage_booking';

export interface OAuthConfig {
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  scopes: string[];
}

/** 연결할 수 있는 사이트·서비스 정의 (레지스트리 항목). */
export interface ServiceConnector {
  id: string;
  name: string;
  kind: ServiceKind;
  /** 이 서비스가 지원하는 로그인 방식. */
  authMethods: AuthMethod[];
  oauth?: OAuthConfig;
  homepageUrl: string;
  /** 환불 신청 페이지. {bookingId}, {externalTransactionId} 치환. */
  refundUrlTemplate?: string;
  /** 예약 관리 페이지. */
  manageBookingUrlTemplate?: string;
  /** 가맹점명·이메일 발신 도메인 매칭용. */
  merchantAliases: string[];
  capabilities: ConnectorCapability[];
}

export type ConnectionStatus = 'connected' | 'needs_reauth' | 'revoked';

/** 사용자 계정 연결 기록. 비밀값은 들어 있지 않다 (서버에 저장해도 되는 형태). */
export interface ServiceConnection {
  connectionId: string;
  userId: string;
  connectorId: string;
  authMethod: AuthMethod;
  /** 사용자가 알아볼 이름 (예: 마스킹한 이메일). 비밀번호·토큰 금지. */
  accountLabel: string;
  status: ConnectionStatus;
  /** 기기 보안 저장소 안의 비밀값 참조. 서버는 이 값으로 아무것도 못 한다. */
  secretRef: string | null;
  scopes: string[];
  connectedAt: string;
  expiresAt: string | null;
}

/** 기기 보안 저장소 추상화 (iOS Keychain / Android Keystore, React Native 브리지로 구현). */
export interface SecretStore {
  put(key: string, secret: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
}

/** 테스트·시뮬레이터용. 실제 앱에서는 쓰지 않는다. */
export class InMemorySecretStore implements SecretStore {
  private m = new Map<string, string>();
  async put(k: string, v: string) {
    this.m.set(k, v);
  }
  async get(k: string) {
    return this.m.get(k) ?? null;
  }
  async delete(k: string) {
    this.m.delete(k);
  }
  get size() {
    return this.m.size;
  }
}

export class ConnectionPolicyError extends Error {}

export type Credentials =
  | { method: 'oauth2'; accessToken: string; refreshToken?: string; expiresAt?: string; scopes?: string[] }
  | { method: 'api_token'; token: string }
  | { method: 'password'; username: string; password: string }
  | { method: 'link_only' };

/** 서버 입력에서 비밀값으로 보이는 필드 (어떤 경로로도 서버에 저장하지 않는다). */
export const SECRET_FIELDS = ['password', 'passwd', 'accessToken', 'refreshToken', 'token', 'apiKey', 'secret', 'clientSecret', 'cookie', 'otp'] as const;

export function findSecretFields(obj: unknown, path = ''): string[] {
  if (!obj || typeof obj !== 'object') return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const p = path ? `${path}.${k}` : k;
    if ((SECRET_FIELDS as readonly string[]).some((f) => f.toLowerCase() === k.toLowerCase())) out.push(p);
    else if (v && typeof v === 'object') out.push(...findSecretFields(v, p));
  }
  return out;
}

/** 이 서비스에 쓸 수 있는 가장 안전한 로그인 방식. */
export function preferredAuthMethod(c: ServiceConnector): AuthMethod {
  const allowed = allowedAuthMethods(c);
  return AUTH_PREFERENCE.find((m) => allowed.includes(m)) ?? 'link_only';
}

/** 정책을 적용한 허용 방식 (선호 순서). 바로가기는 항상 허용. */
export function allowedAuthMethods(c: ServiceConnector): AuthMethod[] {
  const m = [...c.authMethods];
  if (!m.includes('link_only')) m.push('link_only');
  return AUTH_PREFERENCE.filter((x) => m.includes(x));
}

/**
 * 연결 정책 검사 (기기·서버 공용).
 * - 지원하지 않는 방식 거부
 * - 더 안전한 방식(OAuth·토큰)이 있으면 비밀번호 거부
 * - 금융기관 비밀번호 연결은 사용자의 명시적 동의가 있어야 함
 */
export function assertConnectionAllowed(c: ServiceConnector, method: AuthMethod, opts: { acknowledgedFinancialRisk?: boolean } = {}): void {
  const allowed = allowedAuthMethods(c);
  if (!allowed.includes(method)) throw new ConnectionPolicyError(`${c.name}: ${method} 방식은 지원하지 않습니다 (허용: ${allowed.join(', ')})`);
  const best = preferredAuthMethod(c);
  if (method === 'password' && best !== 'password') throw new ConnectionPolicyError(`${c.name}: 비밀번호 대신 ${best} 로그인을 사용하세요`);
  if (method === 'password' && FINANCIAL_KINDS.includes(c.kind) && !opts.acknowledgedFinancialRisk) {
    throw new ConnectionPolicyError(`${c.name}: 금융기관 아이디·비밀번호는 이 휴대폰에만 저장되며, 사용자 동의가 필요합니다`);
  }
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** OAuth 2.0 PKCE: code_verifier / code_challenge(S256). */
export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  const verifier = base64url(raw);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge: base64url(digest) };
}

export function buildAuthorizeUrl(c: ServiceConnector, p: { redirectUri: string; state: string; codeChallenge: string }): string {
  if (!c.oauth) throw new ConnectionPolicyError(`${c.name}은 OAuth를 지원하지 않습니다`);
  const u = new URL(c.oauth.authorizeUrl);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', c.oauth.clientId);
  u.searchParams.set('redirect_uri', p.redirectUri);
  u.searchParams.set('scope', c.oauth.scopes.join(' '));
  u.searchParams.set('state', p.state);
  u.searchParams.set('code_challenge', p.codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

/**
 * 기기 쪽 연결 관리자. 비밀값은 SecretStore에만 두고, 바깥으로는 ServiceConnection(메타데이터)만 내보낸다.
 */
export class ConnectionRegistry {
  private connectors = new Map<string, ServiceConnector>();
  private connections = new Map<string, ServiceConnection>();
  private seq = 0;

  constructor(
    private secrets: SecretStore,
    private userId: string,
    private now: () => string = () => new Date().toISOString(),
  ) {}

  register(c: ServiceConnector): void {
    this.connectors.set(c.id, c);
  }

  catalog(): ServiceConnector[] {
    return [...this.connectors.values()];
  }

  connector(id: string): ServiceConnector {
    const c = this.connectors.get(id);
    if (!c) throw new ConnectionPolicyError(`등록되지 않은 서비스: ${id}`);
    return c;
  }

  list(): ServiceConnection[] {
    return [...this.connections.values()];
  }

  /** 기기 저장용: 연결 기록(비밀값 없음, 보안 저장소 참조만)을 되살린다. */
  restore(list: ServiceConnection[]): void {
    for (const c of list) {
      if (findSecretFields(c).length) throw new ConnectionPolicyError('연결 기록에 비밀값이 들어 있으면 복원하지 않습니다');
      this.connections.set(c.connectionId, { ...c });
      const n = Number(c.connectionId.replace(/\D/g, ''));
      if (n > this.seq) this.seq = n;
    }
  }

  /**
   * 계정 연결. 더 안전한 방식이 있는데 비밀번호로 연결하려 하면 거부한다.
   */
  async connect(connectorId: string, creds: Credentials, accountLabel: string, opts: { acknowledgedFinancialRisk?: boolean } = {}): Promise<ServiceConnection> {
    const c = this.connector(connectorId);
    assertConnectionAllowed(c, creds.method, opts);

    const connectionId = `conn${++this.seq}`;
    let secretRef: string | null = null;
    let expiresAt: string | null = null;
    let scopes: string[] = [];
    if (creds.method !== 'link_only') {
      secretRef = `travel-one/${this.userId}/${connectionId}`;
      const payload =
        creds.method === 'oauth2'
          ? { accessToken: creds.accessToken, refreshToken: creds.refreshToken }
          : creds.method === 'api_token'
            ? { token: creds.token }
            : { username: creds.username, password: creds.password };
      await this.secrets.put(secretRef, JSON.stringify(payload));
      if (creds.method === 'oauth2') {
        expiresAt = creds.expiresAt ?? null;
        scopes = creds.scopes ?? c.oauth?.scopes ?? [];
      }
    }
    const conn: ServiceConnection = {
      connectionId,
      userId: this.userId,
      connectorId,
      authMethod: creds.method,
      accountLabel,
      status: 'connected',
      secretRef,
      scopes,
      connectedAt: this.now(),
      expiresAt,
    };
    this.connections.set(connectionId, conn);
    return conn;
  }

  /** 연결 해제: 기기 저장소의 비밀값까지 지운다. */
  async disconnect(connectionId: string): Promise<void> {
    const conn = this.connections.get(connectionId);
    if (!conn) return;
    if (conn.secretRef) await this.secrets.delete(conn.secretRef);
    this.connections.delete(connectionId);
  }

  /** 만료된 OAuth 연결 표시. */
  refreshStatuses(): ServiceConnection[] {
    const t = Date.parse(this.now());
    const out: ServiceConnection[] = [];
    for (const c of this.connections.values()) {
      if (c.expiresAt && Date.parse(c.expiresAt) <= t && c.status === 'connected') {
        c.status = 'needs_reauth';
        out.push(c);
      }
    }
    return out;
  }

  /** 서버로 보낼 형태 (비밀값 없음). */
  toServer(conn: ServiceConnection): Omit<ServiceConnection, 'secretRef'> & { hasDeviceSecret: boolean } {
    const { secretRef, ...rest } = conn;
    return { ...rest, hasDeviceSecret: !!secretRef };
  }
}

// ───────────────────────── 환불 안내 ─────────────────────────

export interface RefundGuide {
  transactionId: string;
  /** 앱은 환불을 처리하지 않는다. 항상 사용자가 해당 사이트에서 직접 신청. */
  handledBy: 'user_on_site';
  connectorId: string | null;
  serviceName: string;
  url: string | null;
  /** 연결된 계정이 있으면 로그인된 상태로 이동할 수 있다. */
  connected: boolean;
  steps: string[];
}

export function matchConnector(connectors: ServiceConnector[], merchantName: string): ServiceConnector | undefined {
  const m = merchantName.toLowerCase().replace(/\s+/g, '');
  return connectors.find((c) => [c.name, ...c.merchantAliases].some((a) => a && m.includes(a.toLowerCase().replace(/\s+/g, ''))));
}

const fill = (tpl: string, t: Transaction) =>
  tpl.replace('{bookingId}', encodeURIComponent(t.linkedBookingId ?? t.externalTransactionId ?? '')).replace('{externalTransactionId}', encodeURIComponent(t.externalTransactionId ?? ''));

/**
 * 거래의 환불 신청처 안내. 가맹점·예약 사이트를 찾으면 그 환불 페이지로, 못 찾으면 결제한 카드사 바로가기로.
 * 환불이 실제로 들어오면 카드 알림·명세서로 감지되어 예산에 반영된다.
 */
export function refundGuide(t: Transaction, connectors: ServiceConnector[], connections: Array<Pick<ServiceConnection, 'connectorId' | 'status'>>, merchantName = t.merchantName): RefundGuide {
  const site = matchConnector(connectors.filter((c) => !FINANCIAL_KINDS.includes(c.kind)), merchantName);
  const isConnected = (id: string) => connections.some((x) => x.connectorId === id && x.status === 'connected');
  const after = '환불이 처리되면 카드 알림이나 명세서로 자동 반영됩니다.';
  if (site) {
    const url = site.refundUrlTemplate ? fill(site.refundUrlTemplate, t) : site.manageBookingUrlTemplate ? fill(site.manageBookingUrlTemplate, t) : site.homepageUrl;
    return {
      transactionId: t.transactionId,
      handledBy: 'user_on_site',
      connectorId: site.id,
      serviceName: site.name,
      url,
      connected: isConnected(site.id),
      steps: [`${site.name}에서 예약·주문 내역을 열고 환불(취소)을 신청하세요.`, after],
    };
  }
  const issuer = connectors.find((c) => c.kind === 'card_issuer' && t.maskedCardIdentifier && c.merchantAliases.includes(`card:${t.maskedCardIdentifier}`));
  return {
    transactionId: t.transactionId,
    handledBy: 'user_on_site',
    connectorId: issuer?.id ?? null,
    serviceName: issuer?.name ?? merchantName,
    url: issuer?.homepageUrl ?? null,
    connected: issuer ? isConnected(issuer.id) : false,
    steps: [
      `${merchantName}에 직접 환불을 요청하세요 (영수증을 챙기세요).`,
      issuer ? `해결되지 않으면 ${issuer.name}에서 이의 제기를 할 수 있습니다.` : '해결되지 않으면 결제한 카드사에 이의 제기를 할 수 있습니다.',
      after,
    ],
  };
}

/** 예시 커넥터 (실제 제휴사 아님). 테스트·시뮬레이터용. */
export const SAMPLE_CONNECTORS: ServiceConnector[] = [
  {
    id: 'sample-hotel',
    name: '샘플 호텔 예약',
    kind: 'booking_platform',
    authMethods: ['oauth2', 'password'],
    oauth: { authorizeUrl: 'https://auth.example.com/oauth/authorize', tokenUrl: 'https://auth.example.com/oauth/token', clientId: 'travel-one-dev', scopes: ['bookings.read'] },
    homepageUrl: 'https://hotel.example.com',
    refundUrlTemplate: 'https://hotel.example.com/bookings/{bookingId}/cancel',
    merchantAliases: ['신주쿠 호텔', 'hotel.example.com'],
    capabilities: ['import_bookings', 'refund_portal', 'manage_booking'],
  },
  {
    id: 'sample-rail',
    name: '샘플 철도 예매',
    kind: 'transport',
    authMethods: ['api_token', 'password'],
    homepageUrl: 'https://rail.example.com',
    manageBookingUrlTemplate: 'https://rail.example.com/my/{bookingId}',
    merchantAliases: ['특급열차', 'rail.example.com'],
    capabilities: ['import_bookings', 'manage_booking'],
  },
  {
    id: 'sample-ticket',
    name: '샘플 입장권 판매처',
    kind: 'activity',
    authMethods: ['password'],
    homepageUrl: 'https://tickets.example.com',
    refundUrlTemplate: 'https://tickets.example.com/orders/{externalTransactionId}/refund',
    merchantAliases: ['팀랩', 'tickets.example.com'],
    capabilities: ['refund_portal'],
  },
  {
    id: 'sample-card',
    name: '샘플 카드사',
    kind: 'card_issuer',
    // 공식 연동(마이데이터 등)이 있는 카드사 예시
    authMethods: ['oauth2', 'password', 'link_only'],
    oauth: { authorizeUrl: 'https://auth.card.example.com/oauth/authorize', tokenUrl: 'https://auth.card.example.com/oauth/token', clientId: 'travel-one-dev', scopes: ['cards.transactions.read'] },
    homepageUrl: 'https://card.example.com/support',
    merchantAliases: ['card:1234'],
    capabilities: ['import_receipts'],
  },
  {
    id: 'sample-card-legacy',
    name: '샘플 카드사 (공식 연동 없음)',
    kind: 'card_issuer',
    authMethods: ['password', 'link_only'],
    homepageUrl: 'https://legacy-card.example.com',
    merchantAliases: ['card:5555'],
    capabilities: [],
  },
];
