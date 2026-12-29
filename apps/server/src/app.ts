/**
 * Travel One REST API v1 (설계 문서 4절).
 *
 * - 기본 경로 /api/v1, Bearer 토큰 인증 (이메일 로그인으로 받은 액세스 토큰. 개발 모드에서는 dev-<userId>도 허용).
 * - 쓰기 요청은 Idempotency-Key 필수, 수정·삭제는 If-Match: <version>.
 * - 금액은 최소 단위 정수.
 * - 저장: 요청은 메모리의 원장으로 처리하고, 쓰기가 성공하면 응답 전에 Store(PostgreSQL)에 한 트랜잭션으로 저장한다.
 *   서버를 다시 켜면 Store에서 전부 되살린다. 서버는 동행자 공동 경비의 원본이다.
 */

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  ApprovalRequiredError,
  BudgetForecastEngine,
  InvalidTransitionError,
  ItineraryReplanner,
  NotFoundError,
  PAYMENT_SOURCES,
  PiiRedactor,
  SignalParser,
  StaticFxRates,
  TripLedger,
  VersionConflictError,
  buildReport,
  reportHtml,
  toCSV,
  toExcelXml,
  toMinor,
  parseStatement,
  parseBookingEmail,
  sampleFxRates,
  remapIds,
  inviteCode,
  normalizeInviteCode,
  LEDGER_STATE_VERSION,
  type LedgerState,
  refundGuide,
  assertConnectionAllowed,
  findSecretFields,
  parseGoogleTransit,
  allowedAuthMethods,
  preferredAuthMethod,
  SAMPLE_CONNECTORS,
  type ServiceConnector,
  type ServiceConnection,
  type AuthMethod,
  type ConsentSettings,
  type FxRateProvider,
  type IngestResult,
  type ItineraryItem,
  type PaymentSignal,
  type PaymentSource,
  type ReplanProposal,
  type ScheduledPayment,
  type ShareSplit,
  type Transaction,
  type Trip,
  type TripBudget,
  type UserOverride,
} from '@travel-one/core';
import { SerpClient, registerTravelSearch, serpTransit, type Fail } from './travelSearch.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AuthError, AuthService } from './auth.js';
import { DevMailer, type Mailer } from './mailer.js';
import { RateLimiter } from './rateLimit.js';
import { MockSocialVerifier, type SocialVerifier } from './social.js';
import { MemoryStore, StoreConflictError, type AdminActionRecord, type CommitBatch, type ConnectionRecord, type InviteRecord, type PersistedTrip, type Store, type UserSettings } from './store.js';

export interface AppOptions {
  /** 토큰 → userId. 없으면 'dev-<userId>' 형식의 개발용 토큰을 받는다. */
  tokens?: Record<string, string>;
  fx?: FxRateProvider;
  now?: () => string;
  logger?: boolean;
  /** 연결 가능한 사이트·서비스 목록 (기본: 예시 커넥터). */
  connectors?: ServiceConnector[];
  /** 저장소 (기본: 메모리). 운영은 PostgresStore. */
  store?: Store;
  /** 액세스 토큰 서명 키. 없으면 AUTH_SECRET 환경 변수, 개발 모드에서는 실행마다 임시 키. */
  authSecret?: string;
  /** dev-<userId> 개발용 토큰 허용 (기본: NODE_ENV가 production이 아니면 허용). */
  allowDevTokens?: boolean;
  /** 웹 미리보기에서 부를 수 있는 출처 (기본: CORS_ORIGINS 환경 변수, 개발 모드는 localhost). 휴대폰 앱은 CORS와 무관. */
  corsOrigins?: string[];
  /** 메일 수신 서비스(웹훅)가 보내는 비밀값 (기본: INBOUND_EMAIL_SECRET). 없으면 메일 받기 입구를 닫는다. */
  inboundSecret?: string;
  /** 예약 메일 전달 주소의 도메인 (기본: INBOUND_EMAIL_DOMAIN, 개발 모드는 inbox.travel-one.local). */
  inboundDomain?: string;
  /** 소셜 로그인 토큰 확인 (기본: 개발 모드는 테스트용 MockSocialVerifier, 운영은 없음 = 준비 중). */
  socialVerifier?: SocialVerifier;
  /** 테스트 서버: 운영 모드에서도 테스트용 소셜 로그인을 받는다 (기본: TEST_SERVER=1). */
  testServer?: boolean;
  /** 비밀번호 재설정 메일 (기본: 개발 모드는 DevMailer, 운영은 없음 = 준비 중). */
  mailer?: Mailer;
  /** 로그인·가입·재설정 요청 제한: 주소(IP)별 10분에 몇 번 (기본: 운영 모드 30, 개발 모드는 제한 없음). */
  authRateLimit?: number;
  /** 운영자용 계정 삭제 키, 32자 이상 (기본: ADMIN_KEY 환경 변수). 없으면 /admin/*을 닫는다. */
  adminKey?: string;
  /** 대중교통 경로 (Google Routes API) 키 (기본: GOOGLE_MAPS_API_KEY). 없으면 /transit은 501로 앱이 예시 경로를 쓴다. */
  googleMapsKey?: string;
  /** 바깥 API 호출 (테스트용으로 바꿀 수 있다). */
  fetch?: typeof fetch;
  /** 실제 항공·호텔·장소·대중교통 검색 (SerpApi) 키 (기본: SERPAPI_KEY). 없으면 /search/*는 501로 앱이 예시 데이터를 쓴다. */
  serpApiKey?: string;
  /** SerpApi 하루 최대 호출 수 (기본: SERPAPI_DAILY_LIMIT, 없으면 40). */
  serpDailyLimit?: number;
}

interface TripState {
  ledger: TripLedger;
  replanner: ItineraryReplanner;
  proposals: Map<string, { proposal: ReplanProposal; status: 'open' | 'applied' | 'rejected' }>;
  /** 변경 피드: seq → 거래 id (동행자 동기화). */
  changes: Array<{ seq: number; transactionId: string }>;
  paidTransfers: Array<{ from: string; to: string; amount: number; at: string; by: string }>;
  changeSeq: number;
  /** 저장소에 저장된 version (낙관적 잠금). 0 = 아직 저장 안 됨. */
  storedVersion: number;
  /** 마지막으로 저장한 거래 id (삭제된 거래를 DB에서도 지우기 위해). */
  storedTxIds: Set<string>;
  joined: Set<string>;
  invites: InviteRecord[];
}

interface Job {
  id: string;
  status: 'completed' | 'failed';
  results: Array<{ line: number; action: string; transactionId?: string; error?: string }>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const DEFAULT_CONSENTS: ConsentSettings = { notification: true, sms: false, in_app: true, email: true, receipt: true, statement: true, bank_api: false, manual: true };

/** 요청한 쪽의 주소. TRUST_PROXY=1(Render처럼 앞단 프록시가 있는 서버)이면 프록시가 적어 준 주소를 쓴다. */
function clientIp(req: FastifyRequest): string {
  if (process.env.TRUST_PROXY !== '1') return req.ip;
  const h = req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'];
  return String(Array.isArray(h) ? h[0] : (h ?? req.ip)).split(',')[0].trim();
}

export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });
  const production = process.env.NODE_ENV === 'production';
  const store = opts.store ?? new MemoryStore();
  const allowDev = opts.allowDevTokens ?? !production;
  const secret = opts.authSecret ?? process.env.AUTH_SECRET ?? (production ? '' : randomBytes(32).toString('hex'));
  if (!secret) throw new Error('운영 모드에서는 AUTH_SECRET 환경 변수가 필요합니다');
  // 실제 환율 연동 전까지 예시 환율 (JPY 9.0, USD 1380, EUR 1500 등)
  const fx = opts.fx ?? sampleFxRates();
  const now = opts.now ?? (() => new Date().toISOString());
  const trips = new Map<string, TripState>();
  const txIndex = new Map<string, string>(); // txId → tripId
  const idem = new Map<string, { status: number; body: unknown }>();
  const consents = new Map<string, ConsentSettings>();
  const retention = new Map<string, number>();
  const jobs = new Map<string, Job>();
  const deletedUsers = new Set<string>();
  const connectors = new Map((opts.connectors ?? SAMPLE_CONNECTORS).map((c) => [c.id, c] as const));
  /** 서버는 연결 메타데이터만 저장한다. 비밀번호·토큰은 기기 보안 저장소에만 있다. */
  const connections = new Map<string, Omit<ServiceConnection, 'secretRef'> & { hasDeviceSecret: boolean }>();
  let connSeq = 0;
  const redactor = new PiiRedactor();
  const parser = new SignalParser();
  const forecastEngine = new BudgetForecastEngine();
  let tripSeq = 0;
  let jobSeq = 0;
  // 테스트 서버(TEST_SERVER=1): 운영 모드 보안은 그대로 두고 테스트용 소셜 로그인만 연다. 실제 출시 서버에서는 켜지 않는다.
  const testServer = opts.testServer ?? process.env.TEST_SERVER === '1';
  const social = opts.socialVerifier ?? (production && !testServer ? undefined : new MockSocialVerifier());
  if (production && !testServer && social instanceof MockSocialVerifier) throw new Error('운영 모드에서는 테스트용 소셜 로그인을 쓸 수 없습니다');
  const mailer = opts.mailer ?? (production ? undefined : new DevMailer((m) => app.log.info({ to: m.to }, `[개발용 메일] ${m.subject}: ${m.text.split('\n')[0]}`)));
  // 발송 실패나 걸린 시간으로 가입 여부가 드러나지 않게, 응답은 발송을 기다리지 않고 실패는 로그에만 남긴다 (주소·코드는 적지 않는다)
  const quietMailer: Mailer | undefined = mailer && {
    async send(m) {
      mailer.send(m).then(
        () => app.log.info('메일 발송 완료'),
        (e: Error & { status?: number }) => app.log.error({ name: e?.name, status: e?.status }, '메일 발송 실패'),
      );
    },
  };
  const auth = new AuthService(store, { secret, now, social, mailer: quietMailer });

  // ───────── 인증·멱등성 ─────────
  const userOf = (req: FastifyRequest): string => {
    const h = req.headers.authorization ?? '';
    const m = h.match(/^Bearer\s+(.+)$/i);
    if (!m) throw new HttpError(401, 'unauthorized', 'Bearer 토큰이 필요합니다');
    const token = m[1].trim();
    if (opts.tokens?.[token]) return opts.tokens[token];
    const fromLogin = auth.verifyAccess(token);
    // 계정을 지운 뒤에도 액세스 토큰은 15분까지 서명이 유효하다. 그 사이 휴대폰이 데이터를 다시 올리지 못하게 막는다
    if (fromLogin && !deletedUsers.has(fromLogin)) return fromLogin;
    if (allowDev && !opts.tokens && token.startsWith('dev-') && token.length > 4) return token.slice(4);
    throw new HttpError(401, 'unauthorized', '유효하지 않거나 만료된 토큰입니다. 다시 로그인하세요');
  };

  const consentOf = (u: string): ConsentSettings => {
    let c = consents.get(u);
    if (!c) consents.set(u, (c = { ...DEFAULT_CONSENTS }));
    return c;
  };

  // ───────── CORS (웹 미리보기용, 허용한 출처만) ─────────
  const corsOrigins = new Set(opts.corsOrigins ?? (process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim()) : production ? [] : ['http://localhost:8081', 'http://localhost:8089', 'http://localhost:19006']));
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (!origin || !corsOrigins.has(origin)) return;
    reply.header('Access-Control-Allow-Origin', origin);
    reply.header('Vary', 'Origin');
    reply.header('Access-Control-Expose-Headers', 'ETag, Idempotent-Replay');
    if (req.method === 'OPTIONS') {
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, If-Match, If-None-Match');
      reply.header('Access-Control-Max-Age', '600');
      return reply.code(204).send();
    }
  });

  // ───────── 저장소에서 되살리기 ─────────
  const ready = (async () => {
    await store.init();
    const loaded = await store.load();
    for (const t of loaded.trips) restoreTrip(t.tripId, t.data, t.version);
    for (const s of loaded.settings) restoreSettings(s);
  })();
  // 시작 실패(DB 연결 등)는 첫 요청에서 드러나게 한다
  ready.catch(() => {});
  app.addHook('onReady', async () => {
    await ready;
  });
  app.addHook('onClose', async () => {
    await store.close();
  });

  /** 로그인·메일 수신 웹훅·운영자 기능: 사용자 토큰·멱등성 키 없이 받는다 (웹훅과 운영자 기능은 별도 비밀값으로 확인). */
  /** 서버가 살아 있는지 확인하는 주소. 자주 불리므로 DB를 건드리지 않는다 (DB가 쉴 수 있게). */
  const isHealth = (req: FastifyRequest) => req.url === '/healthz';
  app.get('/healthz', async () => ({ ok: true }));

  // 로그인·가입·재설정·소셜 로그인만 제한한다 (토큰 갱신은 앱이 저절로 부르므로 뺀다)
  const LIMITED = new Set(['signup', 'login', 'social', 'password/forgot', 'password/reset'].map((p) => `/api/v1/auth/${p}`));
  const authMax = opts.authRateLimit ?? (production ? 30 : 0);
  const authLimiter = authMax > 0 ? new RateLimiter(authMax, 10 * 60_000) : null;
  app.addHook('onRequest', async (req, reply) => {
    if (!authLimiter || req.method !== 'POST' || !LIMITED.has(req.url.split('?')[0])) return;
    const wait = authLimiter.hit(clientIp(req));
    if (!wait) return;
    reply.header('Retry-After', String(wait));
    throw new HttpError(429, 'too_many_requests', '요청이 너무 많아요. 잠시 뒤 다시 시도하세요');
  });

  const isAuthRoute = (req: FastifyRequest) => req.url.startsWith('/api/v1/auth/') || req.url.startsWith('/api/v1/inbound/') || req.url.startsWith('/api/v1/admin/');

  app.addHook('onRequest', async (req, reply) => {
    if (reply.sent) return;
    await ready;
    if (isHealth(req)) return;
    const r = req as Req;
    r.dirtyTrips = new Set();
    r.dirtyUsers = new Set();
    if (isAuthRoute(req)) return;
    r.userId = userOf(req);
  });

  const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  app.addHook('preHandler', async (req, reply) => {
    // 로그인 요청은 토큰을 돌려주므로 응답을 멱등성 저장소에 남기지 않는다
    if (!WRITE.has(req.method) || isAuthRoute(req)) return;
    const key = req.headers['idempotency-key'];
    if (!key || Array.isArray(key)) throw new HttpError(400, 'idempotency_key_required', '쓰기 요청에는 Idempotency-Key 헤더가 필요합니다');
    const k = `${uid(req)}:${req.method}:${req.url}:${key}`;
    const prev = idem.get(k) ?? (await store.getIdempotency(k));
    if (prev) {
      reply.header('Idempotent-Replay', 'true');
      return reply.code(prev.status).send(prev.body);
    }
    (req as Req).idemKey = k;
  });
  // 쓰기가 성공하면 응답을 보내기 전에 바뀐 여행·설정·멱등성 기록을 한 트랜잭션으로 저장한다.
  app.addHook('onSend', async (req, reply, payload) => {
    const r = req as Req;
    if (!WRITE.has(req.method) || isAuthRoute(req) || reply.statusCode >= 500 || reply.getHeader('Idempotent-Replay')) return payload;
    const k = r.idemKey;
    let idemRec: { status: number; body: unknown } | undefined;
    if (k) {
      let body: unknown = payload;
      try {
        body = typeof payload === 'string' && String(reply.getHeader('content-type') ?? '').includes('json') ? JSON.parse(payload) : payload;
      } catch {
        /* keep raw */
      }
      idemRec = { status: reply.statusCode, body: typeof body === 'string' || typeof body === 'object' ? body : null };
    }
    const dirty = [...r.dirtyTrips].filter((id) => trips.has(id));
    try {
      await save(dirty, [...r.dirtyUsers], k && idemRec ? { key: k, ...idemRec } : undefined);
      if (k && idemRec) idem.set(k, idemRec);
      return payload;
    } catch (e) {
      // 저장 실패: 메모리를 저장소 상태로 되돌리고 실패를 알린다 (응답한 변경이 사라지는 일이 없게)
      req.log.error(e);
      await rollback(dirty, [...r.dirtyUsers]);
      const conflict = e instanceof StoreConflictError;
      reply.code(conflict ? 409 : 503);
      reply.header('content-type', 'application/json; charset=utf-8');
      reply.removeHeader('etag');
      return JSON.stringify({ error: conflict ? 'store_conflict' : 'store_unavailable', message: conflict ? (e as Error).message + ' 다시 시도하세요' : '저장하지 못했습니다. 잠시 뒤 다시 시도하세요' });
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message, ...err.extra });
    if (err instanceof AuthError) return reply.code(err.status).send({ error: err.code, message: err.message });
    if (err instanceof VersionConflictError) {
      const tripId = txIndex.get(err.transactionId);
      const t = tripId ? trips.get(tripId)?.ledger.find(err.transactionId) : undefined;
      return reply.code(409).send({ error: 'version_conflict', message: err.message, current: t ? serialize(trips.get(tripId!)!.ledger, t) : null });
    }
    if (err instanceof StoreConflictError) return reply.code(409).send({ error: 'store_conflict', message: err.message + ' 다시 시도하세요' });
    if (err instanceof NotFoundError) return reply.code(404).send({ error: 'not_found', message: err.message });
    if (err instanceof InvalidTransitionError) return reply.code(422).send({ error: 'invalid_transition', message: err.message });
    if (err instanceof ApprovalRequiredError) return reply.code(409).send({ error: 'approval_required', message: err.message, items: err.items });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      // 내부 오류 내용(DB 메시지 등)은 로그에만 남긴다
      req.log.error(err);
      return reply.code(status).send({ error: 'internal', message: production ? '서버에 문제가 생겼어요. 잠시 뒤 다시 시도하세요' : (err as Error).message });
    }
    return reply.code(status).send({ error: 'bad_request', message: (err as Error).message });
  });

  // ───────── 도우미 ─────────
  const uid = (req: FastifyRequest) => (req as Req).userId;

  const tripFor = (req: FastifyRequest, tripId: string): TripState => {
    const s = trips.get(tripId);
    if (!s) throw new HttpError(404, 'not_found', `여행 없음: ${tripId}`);
    if (!s.ledger.trip.members.some((m) => m.id === uid(req))) throw new HttpError(403, 'forbidden', '이 여행의 멤버가 아닙니다');
    if (WRITE.has(req.method)) (req as Req).dirtyTrips.add(tripId);
    return s;
  };

  /** 사용자 설정(권한·보존 기간·계정 연결)을 바꾼 요청 표시. */
  const touchUser = (req: FastifyRequest, u = uid(req)) => (req as Req).dirtyUsers.add(u);

  // ───────── 저장 형식 ↔ 메모리 ─────────
  function makeState(tripId: string, ledger: TripLedger, p?: Partial<PersistedTrip>, storedVersion = 0): TripState {
    const state: TripState = {
      ledger,
      replanner: new ItineraryReplanner(forecastEngine),
      proposals: new Map((p?.proposals ?? []).map((x) => [x.id, { proposal: x.proposal, status: x.status }])),
      changes: p?.changes ?? [],
      paidTransfers: p?.paidTransfers ?? [],
      changeSeq: p?.changeSeq ?? 0,
      storedVersion,
      storedTxIds: new Set(storedVersion ? ledger.list({ includeDeleted: true }).map((t) => t.transactionId) : []),
      joined: new Set(p?.joined ?? []),
      invites: p?.invites ?? [],
    };
    ledger.subscribe((e) => {
      if (e.transactionId) {
        txIndex.set(e.transactionId, tripId);
        state.changes.push({ seq: ++state.changeSeq, transactionId: e.transactionId });
      }
    });
    trips.set(tripId, state);
    for (const t of ledger.list({ includeDeleted: true })) txIndex.set(t.transactionId, tripId);
    const n = Number(/^trip-(\d+)$/.exec(tripId)?.[1] ?? 0);
    if (n > tripSeq) tripSeq = n;
    return state;
  }

  function persistTrip(s: TripState): PersistedTrip {
    return {
      ledger: s.ledger.exportState(),
      changeSeq: s.changeSeq,
      changes: s.changes,
      paidTransfers: s.paidTransfers,
      proposals: [...s.proposals].map(([id, v]) => ({ id, proposal: v.proposal, status: v.status })),
      joined: [...s.joined],
      invites: s.invites,
    };
  }

  function restoreTrip(tripId: string, data: PersistedTrip, version: number) {
    for (const [txId, tid] of txIndex) if (tid === tripId) txIndex.delete(txId);
    makeState(tripId, TripLedger.fromState(data.ledger, { fx, now }), structuredClone(data), version);
  }

  function settingsOf(u: string): UserSettings {
    return { userId: u, consents: { ...consentOf(u) }, rawRetentionDays: retention.get(u) ?? 90, connections: [...connections.values()].filter((c) => c.userId === u) as ConnectionRecord[] };
  }

  function restoreSettings(s: UserSettings) {
    consents.set(s.userId, { ...DEFAULT_CONSENTS, ...s.consents });
    retention.set(s.userId, s.rawRetentionDays);
    for (const [id, c] of connections) if (c.userId === s.userId) connections.delete(id);
    for (const c of s.connections) {
      connections.set(c.connectionId, c);
      const n = Number(/^conn-(\d+)$/.exec(c.connectionId)?.[1] ?? 0);
      if (n > connSeq) connSeq = n;
    }
  }

  /** 메모리의 여행·설정을 한 트랜잭션으로 저장한다. 실패하면 부른 쪽에서 rollback한다. */
  async function save(tripIds: string[], users: string[], idempotency?: CommitBatch['idempotency']) {
    const batch = tripIds.map((id) => {
      const s = trips.get(id)!;
      const data = persistTrip(s);
      const ids = new Set(data.ledger.transactions.map((x) => x.transactionId));
      return { tripId: id, data, expectedVersion: s.storedVersion, removedTransactionIds: [...s.storedTxIds].filter((x) => !ids.has(x)), ids };
    });
    const versions = await store.commit({ trips: batch.map(({ ids: _ids, ...rest }) => rest), settings: users.map(settingsOf), idempotency });
    for (const b of batch) {
      const s = trips.get(b.tripId)!;
      s.storedVersion = versions[b.tripId];
      s.storedTxIds = b.ids;
    }
  }

  async function rollback(tripIds: string[], users: string[]) {
    const loaded = await store.load().catch(() => null);
    if (!loaded) return;
    for (const id of tripIds) {
      const t = loaded.trips.find((x) => x.tripId === id);
      if (t) restoreTrip(id, t.data, t.version);
      else {
        trips.delete(id);
        for (const [txId, tid] of txIndex) if (tid === id) txIndex.delete(txId);
      }
    }
    for (const u of users) {
      const s = loaded.settings.find((x) => x.userId === u);
      if (s) restoreSettings(s);
      else {
        consents.delete(u);
        retention.delete(u);
        for (const [id, c] of connections) if (c.userId === u) connections.delete(id);
      }
    }
  }

  const visible = (l: TripLedger, t: Transaction, u: string) => t.userId === u || l.isShared(t);

  const txFor = (req: FastifyRequest, txId: string): { s: TripState; t: Transaction } => {
    const tripId = txIndex.get(txId);
    if (!tripId) throw new HttpError(404, 'not_found', `거래 없음: ${txId}`);
    const s = tripFor(req, tripId);
    const t = s.ledger.get(txId);
    if (!visible(s.ledger, t, uid(req))) throw new HttpError(404, 'not_found', `거래 없음: ${txId}`);
    return { s, t };
  };

  const ifMatch = (req: FastifyRequest): number => {
    const h = req.headers['if-match'];
    if (h == null || Array.isArray(h)) throw new HttpError(428, 'if_match_required', '수정·삭제에는 If-Match: <version> 헤더가 필요합니다');
    const v = Number(String(h).replace(/"/g, ''));
    if (!Number.isInteger(v)) throw new HttpError(400, 'bad_request', 'If-Match는 정수 version이어야 합니다');
    return v;
  };

  const serialize = (l: TripLedger, t: Transaction, withRevisions = false) => {
    const { revisions, ...rest } = t;
    return {
      ...rest,
      effectiveMerchantName: l.merchantOf(t),
      effectiveCategory: l.categoryOf(t),
      effectiveAmount: l.effectiveAmount(t),
      ...(withRevisions ? { revisions } : {}),
    };
  };

  const withPersonal = (l: TripLedger, t: Transaction, u: string) => ({ ...serialize(l, t), personalAmount: l.personalAmount(t, u) });

  const send = (reply: FastifyReply, l: TripLedger, t: Transaction, u: string, code = 200) => {
    reply.header('ETag', String(t.version));
    return reply.code(code).send(withPersonal(l, t, u));
  };

  const ingestAs = (s: TripState, u: string, sig: PaymentSignal): IngestResult & { error?: string } => {
    const forbidden = redactor.findForbidden(sig as unknown as Record<string, unknown>);
    if (forbidden.length) return { action: 'rejected', reason: `민감정보 필드는 받지 않습니다: ${forbidden.join(', ')}` };
    if (!PAYMENT_SOURCES.includes(sig.source)) return { action: 'rejected', reason: `알 수 없는 출처: ${sig.source}` };
    if (!consentOf(u)[sig.source]) return { action: 'ignored_no_consent', reason: `${sig.source} 수집 권한 꺼짐` };
    return s.ledger.ingest(sig, { userId: u });
  };

  const ingestResult = (s: TripState, u: string, r: IngestResult) => ({
    action: r.action,
    score: r.score,
    reason: r.reason,
    transaction: r.transaction ? withPersonal(s.ledger, r.transaction, u) : undefined,
    created: r.created ? withPersonal(s.ledger, r.created, u) : undefined,
  });

  const trackNew = (tripId: string, s: TripState) => {
    for (const t of s.ledger.list({ includeDeleted: true })) txIndex.set(t.transactionId, tripId);
  };

  // ───────── 여행 ─────────
  app.post('/api/v1/trips', async (req, reply) => {
    const u = uid(req);
    const body = req.body as { trip: Omit<Trip, 'tripId'> & { tripId?: string }; budget: TripBudget; itinerary?: ItineraryItem[]; scheduledPayments?: ScheduledPayment[] };
    if (!body?.trip || !body?.budget) throw new HttpError(400, 'bad_request', 'trip, budget이 필요합니다');
    const tripId = body.trip.tripId ?? `trip-${++tripSeq}`;
    if (trips.has(tripId)) throw new HttpError(409, 'conflict', `이미 있는 여행: ${tripId}`);
    const trip: Trip = { ...body.trip, tripId, members: body.trip.members?.length ? body.trip.members : [{ id: u, name: u }] };
    if (!trip.members.some((m) => m.id === u)) trip.members.push({ id: u, name: u });
    const ledger = new TripLedger({
      trip,
      budget: body.budget,
      userId: u,
      fx,
      itinerary: body.itinerary ?? [],
      scheduledPayments: body.scheduledPayments ?? [],
      // 서버는 멤버별 권한을 따로 확인한다.
      privacy: { consents: Object.fromEntries(PAYMENT_SOURCES.map((p) => [p, true])) as ConsentSettings },
      now,
      idPrefix: `${tripId}-tx`,
    });
    makeState(tripId, ledger);
    (req as Req).dirtyTrips.add(tripId);
    return reply.code(201).send({ trip, budget: ledger.budget });
  });

  // ───────── 여행 공유 (휴대폰 ↔ 서버) ─────────
  // 휴대폰은 여행 원장을 통째로 올리고 받는다. version으로 낙관적 잠금: 그사이 다른 동행자가 올렸으면 409와 서버 상태.
  const serverPrivacy = () => ({ consents: Object.fromEntries(PAYMENT_SOURCES.map((p) => [p, true])) as ConsentSettings, rawRetentionDays: 90, shareScope: 'shared_only' as const });

  app.get('/api/v1/trips/:tripId/state', async (req, reply) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const etag = `"${s.storedVersion}"`;
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    reply.header('etag', etag);
    return { version: s.storedVersion, state: s.ledger.exportState(), joined: [...s.joined] };
  });

  app.put('/api/v1/trips/:tripId/state', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const u = uid(req);
    const { state } = (req.body ?? {}) as { state?: LedgerState };
    if (!state || state.schemaVersion !== LEDGER_STATE_VERSION) throw new HttpError(400, 'bad_request', '지원하지 않는 원장 형식입니다');
    if (state.trip?.tripId !== tripId) throw new HttpError(400, 'bad_request', '여행 id가 맞지 않습니다');
    if (!/^trip-[a-z0-9-]{1,40}$/.test(tripId)) throw new HttpError(400, 'bad_request', '여행 id 형식이 올바르지 않습니다');
    if (findSecretFields(state).length) throw new HttpError(400, 'secret_not_allowed', '비밀값은 올릴 수 없습니다');
    const ifMatch = req.headers['if-match'];
    const expected = ifMatch == null ? 0 : Number(String(ifMatch).replace(/"/g, ''));
    const cur = trips.get(tripId);
    if (cur) {
      if (!cur.ledger.trip.members.some((m) => m.id === u)) throw new HttpError(403, 'forbidden', '이 여행의 멤버가 아닙니다');
      if (expected !== cur.storedVersion) return reply.code(409).send({ error: 'version_conflict', message: '동행자가 먼저 바꿨어요', version: cur.storedVersion, state: cur.ledger.exportState() });
    } else if (expected !== 0) throw new HttpError(404, 'not_found', `여행 없음: ${tripId}`);
    const next = structuredClone(state);
    next.userId = u;
    next.privacy = serverPrivacy();
    // 초대로 들어온 사람은 옛 상태를 올려도 빠지지 않는다
    for (const id of cur?.joined ?? []) if (!next.trip.members.some((m) => m.id === id)) next.trip.members.push(cur!.ledger.trip.members.find((m) => m.id === id) ?? { id, name: id });
    if (!next.trip.members.some((m) => m.id === u)) throw new HttpError(400, 'bad_request', '올린 여행에 내가 멤버로 들어 있어야 합니다');
    const ledger = TripLedger.fromState(next, { fx, now });
    const old = cur;
    const s = makeState(tripId, ledger, old ? persistTrip(old) : undefined, old?.storedVersion ?? 0);
    if (old) s.storedTxIds = old.storedTxIds;
    (req as Req).dirtyTrips.add(tripId);
    return reply.code(old ? 200 : 201).send({ version: (old?.storedVersion ?? 0) + 1 });
  });

  /** 초대 코드 만들기. memberId: 이름만 적어 둔 동행자 자리를 이 코드로 들어올 사람에게 준다. */
  app.post('/api/v1/trips/:tripId/invites', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const { memberId = null } = (req.body ?? {}) as { memberId?: string | null };
    if (memberId) {
      if (!s.ledger.trip.members.some((m) => m.id === memberId)) throw new HttpError(404, 'not_found', '동행자 없음');
      if (memberId === u || s.joined.has(memberId)) throw new HttpError(409, 'already_joined', '이미 들어온 동행자입니다');
    }
    const at = now();
    // 같은 자리에 아직 안 쓴 코드가 있으면 그것을 다시 준다
    const live = s.invites.find((i) => !i.usedBy && i.memberId === memberId && Date.parse(i.expiresAt) > Date.parse(at));
    if (live) {
      (req as Req).dirtyTrips.delete(tripId); // 바뀐 것 없음
      return reply.code(200).send(live);
    }
    let code = inviteCode(randomBytes(8));
    while ([...trips.values()].some((t) => t.invites.some((i) => i.code === code))) code = inviteCode(randomBytes(8));
    const inv: InviteRecord = { code, memberId, createdBy: u, createdAt: at, expiresAt: new Date(Date.parse(at) + 7 * 864e5).toISOString(), usedBy: null };
    s.invites.push(inv);
    return reply.code(201).send(inv);
  });

  const findInvite = (raw: string) => {
    const code = normalizeInviteCode(raw);
    for (const [tripId, s] of trips) {
      const inv = s.invites.find((i) => i.code === code);
      if (inv) return { tripId, s, inv };
    }
    return null;
  };

  /** 초대 코드 확인 (참여 전에 어떤 여행인지 보여 주기). */
  app.get('/api/v1/invites/:code', async (req) => {
    const f = findInvite((req.params as { code: string }).code);
    if (!f || f.inv.usedBy || Date.parse(f.inv.expiresAt) <= Date.parse(now())) throw new HttpError(404, 'invite_not_found', '없거나 만료된 초대 코드예요');
    const t = f.s.ledger.trip;
    return { tripId: f.tripId, name: t.name, startDate: t.startDate, days: t.days, invitedBy: t.members.find((m) => m.id === f.inv.createdBy)?.name ?? '', memberName: f.inv.memberId ? (t.members.find((m) => m.id === f.inv.memberId)?.name ?? null) : null, members: t.members.length };
  });

  /** 초대 코드로 여행에 들어가기. 이름만 적어 둔 동행자 자리가 있으면 그 자리의 결제·나눠 낸 기록을 이어받는다. */
  app.post('/api/v1/invites/:code/accept', async (req) => {
    const u = uid(req);
    const f = findInvite((req.params as { code: string }).code);
    if (!f || Date.parse(f.inv.expiresAt) <= Date.parse(now())) throw new HttpError(404, 'invite_not_found', '없거나 만료된 초대 코드예요');
    const { tripId, s, inv } = f;
    if (s.ledger.trip.members.some((m) => m.id === u)) return { tripId, joined: false };
    if (inv.usedBy) throw new HttpError(404, 'invite_not_found', '이미 쓴 초대 코드예요');
    const me = await auth.user(u);
    let state = s.ledger.exportState();
    if (inv.memberId && state.trip.members.some((m) => m.id === inv.memberId)) state = remapIds(state, { [inv.memberId]: u });
    else state.trip.members.push({ id: u, name: me?.name ?? u });
    const next = makeState(tripId, TripLedger.fromState(state, { fx, now }), persistTrip(s), s.storedVersion);
    next.storedTxIds = s.storedTxIds;
    next.joined.add(u);
    next.invites = s.invites.map((i) => (i.code === inv.code ? { ...i, usedBy: u } : i));
    (req as Req).dirtyTrips.add(tripId);
    return { tripId, joined: true };
  });

  app.get('/api/v1/trips/:tripId', async (req) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    return { trip: s.ledger.trip, budget: s.ledger.budget, itinerary: s.ledger.itinerary, scheduledPayments: s.ledger.scheduledPayments };
  });

  // ───────── 4.1 예산 ─────────
  app.get('/api/v1/trips/:tripId/budget', async (req) => tripFor(req, (req.params as { tripId: string }).tripId).ledger.budget);

  app.put('/api/v1/trips/:tripId/budget', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const b = req.body as Partial<TripBudget>;
    const patch: Partial<TripBudget> = {};
    for (const k of ['total', 'reserve', 'defaultDaily', 'plannedDailyDiscretionary'] as const) {
      if (b?.[k] == null) continue;
      if (!Number.isInteger(b[k]) || (b[k] as number) < 0) throw new HttpError(400, 'bad_request', `${k}는 0 이상의 정수`);
      patch[k] = b[k] as number;
    }
    s.ledger.setBudget(patch);
    return s.ledger.budget;
  });

  app.put('/api/v1/trips/:tripId/budget/categories', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const { categories } = req.body as { categories: Record<string, number> };
    s.ledger.setBudget({ categories });
    return s.ledger.budget;
  });

  app.put('/api/v1/trips/:tripId/budget/daily/:date', async (req) => {
    const { tripId, date } = req.params as { tripId: string; date: string };
    const s = tripFor(req, tripId);
    const { amount } = req.body as { amount: number };
    s.ledger.setBudget({ daily: { [date]: amount } });
    return s.ledger.budget;
  });

  app.get('/api/v1/trips/:tripId/budget/summary', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    return s.ledger.summary(uid(req));
  });

  app.get('/api/v1/trips/:tripId/forecast', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    return forecastEngine.run(s.ledger, uid(req));
  });

  // ───────── 4.2 거래 ─────────
  app.get('/api/v1/trips/:tripId/transactions', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const q = req.query as Record<string, string | undefined>;
    const u = uid(req);
    const items = s.ledger
      .list({
        includeDeleted: q.includeDeleted === 'true',
        status: q.status as never,
        type: q.type as never,
        category: q.category,
        needsReview: q.needsReview === 'true',
        memberId: q.member,
      })
      .filter((t) => visible(s.ledger, t, u))
      .filter((t) => !q.date || s.ledger.localDateOf(t) === q.date)
      .map((t) => withPersonal(s.ledger, t, u));
    return { items, count: items.length };
  });

  app.post('/api/v1/trips/:tripId/transactions', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const body = req.body as Omit<PaymentSignal, 'source'>;
    const r = ingestAs(s, u, { ...body, kind: body.kind ?? 'purchase', source: 'manual' } as PaymentSignal);
    trackNew(tripId, s);
    if (r.action === 'rejected') throw new HttpError(400, 'rejected', r.reason ?? '거부됨');
    return reply.code(201).send(ingestResult(s, u, r));
  });

  app.get('/api/v1/transactions/:txId', async (req) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    const linked = s.ledger.list({ includeDeleted: true }).filter((x) => x.refundOf === t.transactionId || t.suspectedDuplicateOf === x.transactionId);
    const signals = s.ledger.storedSignals().filter((g) => t.signalIds.includes(g.id)).map(({ id, source, kind, receivedAt, rawRef }) => ({ id, source, kind, receivedAt, hasRaw: !!rawRef }));
    return { ...serialize(s.ledger, t, true), personalAmount: s.ledger.personalAmount(t, uid(req)), linkedTransactions: linked.map((x) => serialize(s.ledger, x)), signals };
  });

  app.patch('/api/v1/transactions/:txId', async (req, reply) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    const patch = req.body as UserOverride;
    const allowed: Array<keyof UserOverride> = ['merchantName', 'baseAmount', 'category', 'subcategory', 'transactionDate', 'budgetInclusion', 'shared'];
    const clean: UserOverride = {};
    for (const k of allowed) if (patch?.[k] !== undefined) (clean as Record<string, unknown>)[k] = patch[k];
    if (clean.baseAmount != null && !Number.isInteger(clean.baseAmount)) throw new HttpError(400, 'bad_request', 'baseAmount는 정수');
    s.ledger.edit(t.transactionId, clean, { expectedVersion: ifMatch(req), actorId: uid(req) });
    return send(reply, s.ledger, t, uid(req));
  });

  app.delete('/api/v1/transactions/:txId', async (req, reply) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    s.ledger.delete(t.transactionId, { expectedVersion: ifMatch(req), actorId: uid(req) });
    return send(reply, s.ledger, t, uid(req));
  });

  const simple = (path: string, fn: (s: TripState, t: Transaction, req: FastifyRequest) => void) =>
    app.post(path, async (req, reply) => {
      const { s, t } = txFor(req, (req.params as { txId: string }).txId);
      fn(s, t, req);
      return send(reply, s.ledger, t, uid(req));
    });
  const ver = (req: FastifyRequest) => (req.headers['if-match'] != null ? ifMatch(req) : undefined);

  simple('/api/v1/transactions/:txId/restore', (s, t, req) => s.ledger.restore(t.transactionId, { expectedVersion: ver(req), actorId: uid(req) }));
  simple('/api/v1/transactions/:txId/revert', (s, t, req) => s.ledger.revert(t.transactionId, { toVersion: (req.body as { toVersion?: number } | undefined)?.toVersion, expectedVersion: ver(req), actorId: uid(req) }));
  simple('/api/v1/transactions/:txId/confirm', (s, t, req) => s.ledger.confirm(t.transactionId, { expectedVersion: ver(req), actorId: uid(req) }));
  simple('/api/v1/transactions/:txId/exclude', (s, t, req) => s.ledger.exclude(t.transactionId, { expectedVersion: ver(req), actorId: uid(req) }));
  simple('/api/v1/transactions/:txId/merge', (s, t, req) => {
    const { duplicateId } = req.body as { duplicateId: string };
    if (txIndex.get(duplicateId) !== t.tripId) throw new HttpError(400, 'bad_request', '같은 여행의 거래만 병합할 수 있습니다');
    s.ledger.mergeManually(t.transactionId, duplicateId, uid(req));
  });

  // 잘못 합쳐진 결제 나누기: 나눌 수 있는 조각 보기 → 하나 떼기
  app.get('/api/v1/transactions/:txId/merged-parts', async (req) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    return { items: s.ledger.mergedParts(t.transactionId) };
  });
  app.post('/api/v1/transactions/:txId/split', async (req, reply) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    const signalId = String((req.body as { signalId?: string } | undefined)?.signalId ?? '');
    if (!s.ledger.mergedParts(t.transactionId).some((p) => p.signalId === signalId)) throw new HttpError(400, 'not_splittable', '나눌 수 있는 결제가 아닙니다');
    const out = s.ledger.splitMerged(t.transactionId, signalId, { actorId: uid(req) });
    return reply.code(201).send({ original: withPersonal(s.ledger, t, uid(req)), split: withPersonal(s.ledger, out, uid(req)) });
  });

  app.get('/api/v1/transactions/:txId/revisions', async (req) => {
    const { t } = txFor(req, (req.params as { txId: string }).txId);
    return { items: t.revisions };
  });

  /**
   * 환불 안내. 앱은 환불을 신청·처리하지 않는다 (사용자 결정): 해당 사이트의 환불 페이지로 이동만 안내하고,
   * 실제 환불은 카드사 알림·명세서 신호로 들어올 때 반영된다.
   */
  app.get('/api/v1/transactions/:txId/refund-guide', async (req) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    const mine = [...connections.values()].filter((c) => c.userId === uid(req));
    return refundGuide(t, [...connectors.values()], mine, s.ledger.merchantOf(t));
  });

  app.put('/api/v1/transactions/:txId/splits', async (req, reply) => {
    const { s, t } = txFor(req, (req.params as { txId: string }).txId);
    const body = req.body as { mode: 'equal' | 'amount' | 'ratio'; splits?: ShareSplit[]; weights?: Record<string, number> };
    let splits: ShareSplit[] | null = null;
    const members = s.ledger.trip.members.map((m) => m.id);
    const amount = s.ledger.effectiveAmount(t);
    if (body.mode === 'amount') {
      splits = body.splits ?? [];
      if (splits.reduce((a, x) => a + x.amount, 0) !== amount) throw new HttpError(400, 'bad_request', `분담 합계가 거래 금액(${amount})과 같아야 합니다`);
    } else if (body.mode === 'ratio') {
      const w = body.weights ?? {};
      const total = Object.values(w).reduce((a, v) => a + v, 0);
      splits = members.map((m) => ({ memberId: m, amount: total ? Math.trunc((amount * (w[m] ?? 0)) / total) : 0 }));
      const rest = amount - splits.reduce((a, x) => a + x.amount, 0);
      (splits.find((x) => x.memberId === t.payerId) ?? splits[0]).amount += rest;
    }
    if (splits?.some((x) => !members.includes(x.memberId))) throw new HttpError(400, 'bad_request', '여행 멤버가 아닌 사람이 있습니다');
    s.ledger.setSplits(t.transactionId, splits, { expectedVersion: ver(req), actorId: uid(req) });
    return send(reply, s.ledger, t, uid(req));
  });

  // ───────── 4.3 신호 수집 ─────────
  app.post('/api/v1/trips/:tripId/signals', async (req) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const { signals } = req.body as { signals: PaymentSignal[] };
    if (!Array.isArray(signals)) throw new HttpError(400, 'bad_request', 'signals 배열이 필요합니다');
    const results = signals.map((sig) => ingestResult(s, u, ingestAs(s, u, sig)));
    trackNew(tripId, s);
    const counts: Record<string, number> = {};
    for (const r of results) counts[r.action] = (counts[r.action] ?? 0) + 1;
    return { results, counts, summary: s.ledger.summary(u) };
  });

  app.post('/api/v1/trips/:tripId/receipts', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const { ocr, imageRef } = req.body as { ocr: Omit<PaymentSignal, 'source' | 'kind'>; imageRef?: string };
    const r = ingestAs(s, u, { ...ocr, source: 'receipt', kind: 'purchase', rawRef: imageRef } as PaymentSignal);
    trackNew(tripId, s);
    return reply.code(201).send(ingestResult(s, u, r));
  });

  /** 카드 명세서 CSV: date,merchant,currency,amount,base_amount,card,external_id (헤더 1줄). */
  app.post('/api/v1/trips/:tripId/statements', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const { format, content, rows } = (req.body ?? {}) as { format?: 'csv' | 'xls' | 'html' | 'rows' | 'pdf'; content?: string; rows?: string[][] };
    if (format === 'pdf') throw new HttpError(415, 'unsupported_format', 'PDF 명세서는 아직 지원하지 않습니다 (CSV·엑셀로 올려 주세요)');
    if (format === 'rows' ? !Array.isArray(rows) : typeof content !== 'string') throw new HttpError(400, 'bad_request', 'content(CSV·엑셀 HTML) 또는 rows가 필요합니다');
    const parsed = parseStatement(format === 'rows' ? rows! : content!, { baseCurrency: s.ledger.trip.baseCurrency, defaultYear: Number(s.ledger.trip.startDate.slice(0, 4)) });
    const job: Job = { id: `job-${++jobSeq}`, status: 'completed', results: [] };
    for (const row of parsed.rows) {
      if (!row.signal) {
        job.results.push({ line: row.line, action: row.status === 'error' ? 'rejected' : 'skipped', error: row.reason });
        continue;
      }
      const r = ingestAs(s, u, row.signal);
      job.results.push({ line: row.line, action: r.action, transactionId: r.transaction?.transactionId, error: r.action === 'rejected' ? r.reason : undefined });
    }
    trackNew(tripId, s);
    jobs.set(job.id, job);
    return reply.code(202).send({ jobId: job.id, status: job.status });
  });

  app.get('/api/v1/jobs/:jobId', async (req) => {
    const j = jobs.get((req.params as { jobId: string }).jobId);
    if (!j) throw new HttpError(404, 'not_found', '작업 없음');
    return j;
  });

  /** 공유된 예약 확인 이메일 분석 → 결제·취소·결제 예정 금액. 본문은 분석 후 저장하지 않는다. */
  app.post('/api/v1/trips/:tripId/emails/parse', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const { from, subject = '', body = '', html, receivedAt = now(), bookingId } = req.body as { from?: string; subject?: string; body?: string; html?: string; receivedAt?: string; bookingId?: string };
    const booking = parseBookingEmail({ from, subject, text: body, html, receivedAt });
    if (booking.ignoredReason) return reply.code(422).send({ error: 'not_booking', message: booking.ignoredReason, booking });
    if (!consentOf(u).email) throw new HttpError(403, 'consent_required', '예약 메일 수집 권한이 꺼져 있습니다');
    const r = s.ledger.applyBooking(booking, { userId: u, bookingId });
    if (r.kind === 'none') return reply.code(422).send({ error: 'unparseable', message: r.reason, missing: booking.missing, booking });
    trackNew(tripId, s);
    if (r.kind === 'scheduled') return reply.code(201).send({ booking, scheduledPayment: r.scheduled });
    return reply.code(201).send({ booking, ...ingestResult(s, u, r.result) });
  });

  // ───────── 예약 메일 전달 주소 ─────────
  // 사용자마다 t-<무작위>@도메인 주소를 준다. 메일 수신 서비스(Cloudflare Email Routing, SES, Mailgun 등)가
  // 그 주소로 온 메일을 /inbound/email로 넘기면, 예약 정보만 읽어 받은편지함에 넣는다. 메일 본문은 저장하지 않는다.
  // 받은 예약은 사용자가 앱에서 확인하고 추가해야 원장에 들어간다 (주소를 아는 누군가가 보낸 메일이 바로 들어가지 않게).
  const inboundSecret = opts.inboundSecret ?? process.env.INBOUND_EMAIL_SECRET ?? '';
  const inboundDomain = (opts.inboundDomain ?? process.env.INBOUND_EMAIL_DOMAIN ?? (production ? '' : 'inbox.travel-one.local')).toLowerCase();
  const INBOX_MAX = 100;
  const addressOf = (token: string) => `t-${token}@${inboundDomain}`;
  const newToken = () => {
    // 소문자·숫자 20자 (약 100비트). 메일 주소에 그대로 쓸 수 있다.
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    return [...randomBytes(20)].map((b) => abc[b % 32]).join('');
  };

  // ── 여행 돌아보기 · 내 다음 여행 계획 설정 ─────────────────────────────
  // 여행이 이 휴대폰에만 있을 수도 있어 여행 멤버 확인 없이 '내 문서'로 저장한다. 사진은 받지 않는다.
  const RECAP_MAX = 64 * 1024;
  const recapBody = (b: unknown) => {
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'invalid_recap', '돌아보기 내용이 필요합니다');
    const { photos: _p, ...rest } = b as Record<string, unknown>;
    if (JSON.stringify(rest).length > RECAP_MAX) throw new HttpError(413, 'recap_too_large', '돌아보기 내용이 너무 큽니다');
    return rest;
  };
  app.get('/api/v1/trips/:tripId/recap', async (req) => {
    const d = await store.userDoc(uid(req), 'recap', (req.params as { tripId: string }).tripId);
    if (!d) throw new HttpError(404, 'not_found', '돌아보기가 없습니다');
    return d.body;
  });
  app.put('/api/v1/trips/:tripId/recap', async (req) => {
    const tripId = (req.params as { tripId: string }).tripId;
    const body = { ...recapBody(req.body), tripId };
    await store.putUserDoc({ userId: uid(req), kind: 'recap', key: tripId, body, updatedAt: now() });
    return body;
  });
  app.get('/api/v1/me/plan-prefs', async (req) => (await store.userDoc(uid(req), 'plan-prefs', 'me'))?.body ?? null);
  app.put('/api/v1/me/plan-prefs', async (req) => {
    const body = recapBody(req.body);
    await store.putUserDoc({ userId: uid(req), kind: 'plan-prefs', key: 'me', body, updatedAt: now() });
    return body;
  });
  /** 모두의 통계: 익명 동의한 돌아보기만, 분류별 건너뜀·바꿈 비율과 이유. 누가 냈는지·금액·글은 돌려주지 않는다. */
  app.get('/api/v1/stats/recap', async () => {
    const docs = await store.userDocsOfKind('recap');
    const by = new Map<string, { n: number; changed: number; skipped: number; reasons: Map<string, number> }>();
    let shared = 0;
    for (const d of docs) {
      const b = d.body as { shareAnonymous?: boolean; anon?: Array<{ category?: string; result?: string; reasons?: string[] }> };
      if (!b?.shareAnonymous || !Array.isArray(b.anon)) continue;
      shared++;
      for (const row of b.anon) {
        const k = String(row.category ?? '기타');
        const e = by.get(k) ?? { n: 0, changed: 0, skipped: 0, reasons: new Map() };
        e.n++;
        if (row.result === 'changed') e.changed++;
        if (row.result === 'skipped') e.skipped++;
        for (const r of row.reasons ?? []) e.reasons.set(String(r), (e.reasons.get(String(r)) ?? 0) + 1);
        by.set(k, e);
      }
    }
    return {
      recaps: shared,
      categories: [...by].map(([category, e]) => ({ category, items: e.n, changedRate: e.n ? e.changed / e.n : 0, skippedRate: e.n ? e.skipped / e.n : 0, topReasons: [...e.reasons].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, count]) => ({ reason, count })) })),
    };
  });

  app.get('/api/v1/me/inbox', async (req) => {
    const u = uid(req);
    const a = await store.inboxAddress(u);
    const items = await store.inboxItems(u);
    return { enabled: !!inboundDomain, address: a && inboundDomain ? addressOf(a.token) : null, items: items.map(({ userId: _u, ...x }) => x) };
  });

  /** 주소 만들기 (이미 있으면 새 주소로 바꾼다: 이전 주소로 오는 메일은 버린다). */
  app.post('/api/v1/me/inbox/address', async (req, reply) => {
    if (!inboundDomain) throw new HttpError(503, 'inbox_disabled', '메일 받기가 아직 설정되지 않았습니다');
    const u = uid(req);
    const token = newToken();
    await store.setInboxAddress(u, { userId: u, token, createdAt: now() });
    return reply.code(201).send({ address: addressOf(token) });
  });

  app.delete('/api/v1/me/inbox/address', async (req, reply) => {
    await store.setInboxAddress(uid(req), null);
    return reply.code(204).send();
  });

  /** 앱이 받은 예약을 추가했거나 사용자가 버렸을 때. */
  app.delete('/api/v1/me/inbox/:itemId', async (req, reply) => {
    const ok = await store.removeInboxItem(uid(req), (req.params as { itemId: string }).itemId);
    if (!ok) throw new HttpError(404, 'not_found', '받은 예약 없음');
    return reply.code(204).send();
  });

  const secretOk = (got: unknown) => {
    if (!inboundSecret || typeof got !== 'string') return false;
    const a = Buffer.from(got);
    const b = Buffer.from(inboundSecret);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  /**
   * 메일 수신 웹훅. 헤더 X-Inbound-Secret이 맞아야 한다.
   * 본문: { to: string | string[], from, subject, text?, html?, receivedAt? }
   * 주소가 없거나 예약 메일이 아니어도 202로 답한다 (주소가 있는지 알려주지 않기 위해).
   */
  app.post('/api/v1/inbound/email', async (req, reply) => {
    if (!inboundSecret || !inboundDomain) throw new HttpError(404, 'not_found', '없는 경로');
    if (!secretOk(req.headers['x-inbound-secret'])) throw new HttpError(401, 'unauthorized', '비밀값이 맞지 않습니다');
    const b = (req.body ?? {}) as { to?: string | string[]; from?: string; subject?: string; text?: string; html?: string; receivedAt?: string };
    const to = (Array.isArray(b.to) ? b.to : String(b.to ?? '').split(',')).map((x) => x.trim().toLowerCase());
    const esc = inboundDomain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[<\\s])t-([a-z0-9]{20})@${esc}(?:$|[>\\s])`);
    const token = to.map((x) => x.match(re)?.[1]).find(Boolean);
    const addr = token ? await store.inboxAddressByToken(token) : null;
    // 예약 메일 수집 권한을 끈 사용자에게 온 메일은 읽지 않는다
    if (!addr || !consentOf(addr.userId).email) return reply.code(202).send({ accepted: false });
    const receivedAt = b.receivedAt && !Number.isNaN(Date.parse(b.receivedAt)) ? b.receivedAt : now();
    // Gmail에서 이 주소로 자동 전달을 켜면 Gmail이 확인 메일을 보낸다. 코드만 꺼내 앱에 보여 준다.
    if (/@google\.com>?\s*$/i.test(String(b.from ?? '')) && /forwarding|전달/i.test(String(b.subject ?? ''))) {
      const code = `${b.subject ?? ''}\n${b.text ?? ''}`.match(/\(#?(\d{6,12})\)|(?:confirmation\s*code|확인\s*코드)\s*[:：]?\s*(\d{6,12})/i);
      const forwardingCode = code?.[1] ?? code?.[2];
      if (!forwardingCode) return reply.code(202).send({ accepted: false });
      await store.addInboxItem({ id: `ib_${randomBytes(8).toString('hex')}`, userId: addr.userId, receivedAt, forwardingCode }, INBOX_MAX);
      return reply.code(202).send({ accepted: true });
    }
    const booking = parseBookingEmail({ from: b.from, subject: String(b.subject ?? '').slice(0, 500), text: String(b.text ?? '').slice(0, 200_000), html: String(b.html ?? '').slice(0, 500_000), receivedAt });
    if (booking.ignoredReason) return reply.code(202).send({ accepted: false });
    await store.addInboxItem({ id: `ib_${randomBytes(8).toString('hex')}`, userId: addr.userId, receivedAt, booking }, INBOX_MAX);
    return reply.code(202).send({ accepted: true });
  });

  // ───────── 4.4 자산·예정 금액 ─────────
  app.get('/api/v1/trips/:tripId/wallets', async (req) => ({ items: tripFor(req, (req.params as { tripId: string }).tripId).ledger.wallets.list() }));

  app.post('/api/v1/trips/:tripId/wallets', async (req, reply) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const { kind, currency, id } = req.body as { kind: 'cash' | 'transit_card'; currency: string; id?: string };
    return reply.code(201).send(s.ledger.wallets.ensure(kind, currency, id));
  });

  app.post('/api/v1/trips/:tripId/wallets/:walletId/adjust', async (req) => {
    const { tripId, walletId } = req.params as { tripId: string; walletId: string };
    const s = tripFor(req, tripId);
    const { actualBalance } = req.body as { actualBalance: number };
    const t = s.ledger.adjustWallet(walletId, actualBalance);
    trackNew(tripId, s);
    return { wallet: s.ledger.wallets.wallets.get(walletId), uncategorized: t ? withPersonal(s.ledger, t, uid(req)) : null };
  });

  app.get('/api/v1/trips/:tripId/scheduled-payments', async (req) => ({ items: tripFor(req, (req.params as { tripId: string }).tripId).ledger.scheduledPayments }));

  app.post('/api/v1/trips/:tripId/scheduled-payments', async (req, reply) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const b = req.body as Omit<ScheduledPayment, 'paidAmount'>;
    if (!b?.id || !Number.isInteger(b.amount)) throw new HttpError(400, 'bad_request', 'id, amount(정수)가 필요합니다');
    return reply.code(201).send(s.ledger.addScheduledPayment({ ...b, linkedBookingId: b.linkedBookingId ?? null, linkedItineraryId: b.linkedItineraryId ?? null }));
  });

  app.get('/api/v1/fx-rates', async (req) => {
    const { base = 'KRW', quote, at } = req.query as { base?: string; quote?: string; at?: string };
    if (!quote) throw new HttpError(400, 'bad_request', 'quote가 필요합니다');
    try {
      return { base, quote, at: at ?? now(), rate: fx.rate(quote, base, at) };
    } catch (e) {
      throw new HttpError(404, 'not_found', (e as Error).message);
    }
  });

  // ───────── 대중교통 상세 경로 (Google Routes) ─────────
  // 키는 서버에만 둔다. 로그인한 사람만 부를 수 있다 (키 남용 방지).
  const mapsKey = opts.googleMapsKey ?? process.env.GOOGLE_MAPS_API_KEY ?? '';
  const doFetch = opts.fetch ?? fetch;
  const fail: Fail = (status, code, message) => {
    throw new HttpError(status, code, message);
  };
  const toKrw = (amount: number, currency: string) => {
    try {
      return currency === 'KRW' ? amount : amount * fx.rate(currency as never, 'KRW');
    } catch {
      return 0;
    }
  };
  // ───────── 실제 항공·호텔·장소 검색 (SerpApi) ─────────
  const serp = new SerpClient({ key: opts.serpApiKey ?? process.env.SERPAPI_KEY ?? '', fetch: doFetch, dailyLimit: opts.serpDailyLimit ?? (Number(process.env.SERPAPI_DAILY_LIMIT) || 40) });
  registerTravelSearch(app, serp, fail);

  app.get('/api/v1/transit', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const num = (k: string) => {
      const v = Number(q[k]);
      if (!q[k] || !Number.isFinite(v)) throw new HttpError(400, 'bad_request', `${k}가 필요합니다`);
      return v;
    };
    const from = { lat: num('fromLat'), lng: num('fromLng'), name: (q.fromName ?? '출발').slice(0, 80) };
    const to = { lat: num('toLat'), lng: num('toLng'), name: (q.toName ?? '도착').slice(0, 80) };
    const departAt = q.departAt && !Number.isNaN(Date.parse(q.departAt)) ? new Date(q.departAt).toISOString() : undefined;
    // Google Routes 키가 없으면 SerpApi(구글 지도 길찾기)로 받는다
    if (!mapsKey && serp.configured) return serpTransit(serp, from, to, departAt, toKrw, fail);
    if (!mapsKey) throw new HttpError(501, 'transit_not_configured', '대중교통 경로 API 키가 설정되지 않았어요');
    const res = await doFetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': mapsKey,
        'X-Goog-FieldMask': 'routes.duration,routes.travelAdvisory.transitFare,routes.legs.steps.travelMode,routes.legs.steps.staticDuration,routes.legs.steps.distanceMeters,routes.legs.steps.navigationInstruction,routes.legs.steps.transitDetails',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
        travelMode: 'TRANSIT',
        computeAlternativeRoutes: true,
        languageCode: 'ko',
        ...(departAt ? { departureTime: departAt } : {}),
      }),
    }).catch(() => null);
    if (!res || !res.ok) throw new HttpError(502, 'transit_unavailable', '경로 서비스에 연결하지 못했어요');
    const body = (await res.json()) as Parameters<typeof parseGoogleTransit>[0];
    const plan = parseGoogleTransit(body, from, to, toKrw);
    if (!plan) throw new HttpError(404, 'no_transit_route', '대중교통 경로를 찾지 못했어요');
    return plan;
  });

  // ───────── 4.5 일정 재설계 ─────────
  const proposalOut = (p: ReplanProposal) => ({ ...p, forecast: { ...p.forecast, summary: undefined } });

  app.get('/api/v1/trips/:tripId/replan/proposals', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const p = s.replanner.propose(s.ledger);
    s.proposals.set(p.id, { proposal: p, status: 'open' });
    return proposalOut(p);
  });

  app.post('/api/v1/trips/:tripId/replan/proposals', async (req, reply) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const { mode, upgradeOptIn } = (req.body ?? {}) as { mode?: 'save' | 'upgrade'; upgradeOptIn?: boolean };
    if (upgradeOptIn != null) s.replanner.upgradeOptIn = upgradeOptIn;
    if (mode === 'upgrade' && !s.replanner.upgradeOptIn) throw new HttpError(409, 'upgrade_opt_in_required', '업그레이드 추천을 먼저 켜주세요');
    const p = s.replanner.propose(s.ledger, mode);
    s.proposals.set(p.id, { proposal: p, status: 'open' });
    return reply.code(201).send(proposalOut(p));
  });

  const findProposal = (req: FastifyRequest) => {
    const { id } = req.params as { id: string };
    for (const s of trips.values()) {
      const p = s.proposals.get(id);
      if (p) {
        tripFor(req, s.ledger.trip.tripId);
        return { s, p };
      }
    }
    throw new HttpError(404, 'not_found', '제안 없음');
  };

  app.post('/api/v1/replan/proposals/:id/apply', async (req) => {
    const { s, p } = findProposal(req);
    if (p.status !== 'open') throw new HttpError(409, 'proposal_closed', `이미 ${p.status} 상태인 제안입니다`);
    const { itemIds, approvedBookingChanges } = req.body as { itemIds: string[]; approvedBookingChanges?: boolean };
    const changed = s.replanner.apply(s.ledger, p.proposal, itemIds ?? [], { approvedBookingChanges });
    p.status = 'applied';
    return { applied: changed, forecast: forecastEngine.run(s.ledger, uid(req)) };
  });

  app.post('/api/v1/replan/proposals/:id/reject', async (req) => {
    const { p } = findProposal(req);
    p.status = 'rejected';
    return { id: p.proposal.id, status: p.status };
  });

  // ───────── 4.6 동행·정산·보고서·보안 ─────────
  app.get('/api/v1/trips/:tripId/settlement', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    return { ...s.ledger.settlement(), paidTransfers: s.paidTransfers };
  });

  app.post('/api/v1/trips/:tripId/settlement/mark-paid', async (req, reply) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const { from, to, amount } = req.body as { from: string; to: string; amount: number };
    const rec = { from, to, amount, at: now(), by: uid(req) };
    s.paidTransfers.push(rec);
    return reply.code(201).send(rec);
  });

  /** 동행자 동기화 피드: since 이후 바뀐 거래 (본인 거래 + 공동 경비). WebSocket/푸시는 1단계. */
  app.get('/api/v1/trips/:tripId/changes', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const since = Number((req.query as { since?: string }).since ?? 0);
    const u = uid(req);
    const ids = [...new Set(s.changes.filter((c) => c.seq > since).map((c) => c.transactionId))];
    const items = ids.map((id) => s.ledger.find(id)).filter((t): t is Transaction => !!t && visible(s.ledger, t, u)).map((t) => withPersonal(s.ledger, t, u));
    return { seq: s.changes.at(-1)?.seq ?? 0, items };
  });

  app.get('/api/v1/trips/:tripId/report', async (req) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    return buildReport(viewFor(s, uid(req)));
  });

  app.post('/api/v1/trips/:tripId/exports', async (req, reply) => {
    const s = tripFor(req, (req.params as { tripId: string }).tripId);
    const { format } = req.body as { format: 'csv' | 'xlsx' | 'pdf' | 'html' };
    const view = viewFor(s, uid(req));
    const name = `${s.ledger.trip.tripId}-expenses`;
    if (format === 'csv') return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}.csv"`).send('﻿' + toCSV(view));
    if (format === 'xlsx') return reply.header('content-type', 'application/vnd.ms-excel').header('content-disposition', `attachment; filename="${name}.xls"`).send(toExcelXml(view));
    if (format === 'html' || format === 'pdf') {
      // PDF 렌더러는 1단계 (보고서 HTML을 헤드리스 브라우저로 변환). 지금은 인쇄용 HTML을 돌려준다.
      return reply.header('content-type', 'text/html; charset=utf-8').header('x-pdf-pending', format === 'pdf' ? 'true' : 'false').send(reportHtml(buildReport(view)));
    }
    throw new HttpError(400, 'bad_request', 'format은 csv, xlsx, pdf, html 중 하나');
  });

  /** 사용자 관점 보기: 다른 멤버의 개인 거래를 숨긴다. */
  function viewFor(s: TripState, u: string): TripLedger {
    const l = s.ledger;
    const proxy = Object.create(l) as TripLedger;
    proxy.list = (f = {}) => l.list(f).filter((t) => visible(l, t, u));
    proxy.summary = (userId = u) => l.summary(userId);
    proxy.personalAmount = (t, userId = u) => l.personalAmount(t, userId);
    proxy.discretionaryByDay = (userId = u) => l.discretionaryByDay(userId);
    Object.defineProperty(proxy, 'userId', { value: u });
    return proxy;
  }

  // ───────── 서비스 연결 (MCP 등록하듯 계정 연결, OAuth·토큰 우선) ─────────
  app.get('/api/v1/connectors', async () => ({
    items: [...connectors.values()].map((c) => {
      const { oauth, ...rest } = c;
      return { ...rest, oauth: oauth ? { authorizeUrl: oauth.authorizeUrl, clientId: oauth.clientId, scopes: oauth.scopes } : undefined, allowedAuthMethods: allowedAuthMethods(c), preferredAuthMethod: preferredAuthMethod(c) };
    }),
  }));

  app.get('/api/v1/me/connections', async (req) => ({ items: [...connections.values()].filter((c) => c.userId === uid(req)) }));

  /** 기기에서 연결을 마친 뒤 메타데이터만 등록. 비밀값이 들어 있으면 거부한다. */
  app.post('/api/v1/me/connections', async (req, reply) => {
    const u = uid(req);
    const secret = findSecretFields(req.body);
    if (secret.length) throw new HttpError(400, 'secret_not_allowed', `비밀번호·토큰은 서버로 보내지 않습니다 (기기 보안 저장소에 보관): ${secret.join(', ')}`);
    const b = req.body as { connectorId: string; authMethod: AuthMethod; accountLabel: string; acknowledgedFinancialRisk?: boolean; hasDeviceSecret?: boolean; scopes?: string[]; expiresAt?: string | null };
    const c = connectors.get(b?.connectorId);
    if (!c) throw new HttpError(404, 'not_found', `등록되지 않은 서비스: ${b?.connectorId}`);
    try {
      assertConnectionAllowed(c, b.authMethod, { acknowledgedFinancialRisk: b.acknowledgedFinancialRisk });
    } catch (e) {
      throw new HttpError(422, 'connection_not_allowed', (e as Error).message);
    }
    const conn = {
      connectionId: `conn-${++connSeq}`,
      userId: u,
      connectorId: c.id,
      authMethod: b.authMethod,
      accountLabel: String(b.accountLabel ?? '').slice(0, 80),
      status: 'connected' as const,
      scopes: b.scopes ?? [],
      connectedAt: now(),
      expiresAt: b.expiresAt ?? null,
      hasDeviceSecret: b.authMethod !== 'link_only' && b.hasDeviceSecret !== false,
      financial: c.kind === 'card_issuer' || c.kind === 'bank',
    };
    connections.set(conn.connectionId, conn);
    touchUser(req);
    return reply.code(201).send(conn);
  });

  app.delete('/api/v1/me/connections/:id', async (req) => {
    const { id } = req.params as { id: string };
    const c = connections.get(id);
    if (!c || c.userId !== uid(req)) throw new HttpError(404, 'not_found', '연결 없음');
    connections.delete(id);
    touchUser(req);
    return { connectionId: id, disconnected: true, note: '기기 보안 저장소의 비밀값은 앱이 함께 삭제합니다' };
  });

  app.get('/api/v1/me/consents', async (req) => ({ consents: consentOf(uid(req)), rawRetentionDays: retention.get(uid(req)) ?? 90 }));

  app.put('/api/v1/me/consents', async (req) => {
    const u = uid(req);
    touchUser(req);
    const { consents: c, rawRetentionDays } = req.body as { consents?: Partial<ConsentSettings>; rawRetentionDays?: number };
    const cur = consentOf(u);
    for (const [k, v] of Object.entries(c ?? {})) {
      if (!PAYMENT_SOURCES.includes(k as PaymentSource)) throw new HttpError(400, 'bad_request', `알 수 없는 출처: ${k}`);
      if (v === false && cur[k as PaymentSource]) revoke(req, u, k as PaymentSource);
      cur[k as PaymentSource] = !!v;
    }
    if (rawRetentionDays != null) retention.set(u, rawRetentionDays);
    return { consents: cur, rawRetentionDays: retention.get(u) ?? 90 };
  });

  function revoke(req: FastifyRequest, u: string, source: PaymentSource): number {
    consentOf(u)[source] = false;
    touchUser(req, u);
    let n = 0;
    for (const [id, s] of trips)
      if (s.ledger.trip.members.some((m) => m.id === u)) {
        n += s.ledger.purgeRaw(source, u);
        (req as Req).dirtyTrips.add(id);
      }
    return n;
  }

  app.delete('/api/v1/me/consents/:source', async (req) => {
    const { source } = req.params as { source: PaymentSource };
    if (!PAYMENT_SOURCES.includes(source)) throw new HttpError(400, 'bad_request', `알 수 없는 출처: ${source}`);
    return { source, revoked: true, purgedRawSignals: revoke(req, uid(req), source) };
  });

  app.delete('/api/v1/trips/:tripId/payment-data', async (req) => {
    const { tripId } = req.params as { tripId: string };
    return { deletedTransactions: wipePayments(tripFor(req, tripId), uid(req)) };
  });

  const paymentsOf = (s: TripState, u: string) => s.ledger.list({ includeDeleted: true }).filter((t) => t.userId === u);

  /** 한 사람의 결제 기록만 지운다. 반환: 지운 건수. */
  function wipePayments(s: TripState, u: string): number {
    const before = paymentsOf(s, u).map((t) => t.transactionId);
    s.ledger.wipePaymentData(u);
    for (const id of before) txIndex.delete(id);
    s.changes = s.changes.filter((c) => !before.includes(c.transactionId));
    return before.length;
  }

  /** 내가 들어 있는 여행: 혼자 쓰던 여행 / 다른 가입자와 같이 쓰던 여행. */
  function tripsOf(u: string): { solo: string[]; shared: string[] } {
    const out = { solo: [] as string[], shared: [] as string[] };
    for (const [id, s] of trips) {
      if (!s.ledger.trip.members.some((m) => m.id === u)) continue;
      // 다른 가입자: 초대로 들어온 사람 + 여행을 올린 사람(첫 멤버)
      const others = s.ledger.trip.members.some((m, i) => m.id !== u && (s.joined.has(m.id) || i === 0));
      (others ? out.shared : out.solo).push(id);
    }
    return out;
  }

  function forgetTrips(ids: string[]) {
    for (const id of ids) trips.delete(id);
    for (const [txId, tid] of txIndex) if (ids.includes(tid)) txIndex.delete(txId);
  }

  // 계정 삭제 (Google Play·App Store 필수). 확인 문구 { confirm: 'DELETE' } 가 있어야 한다.
  // - 혼자 쓰던 여행(다른 가입자가 없는 여행)은 통째로 지운다.
  // - 동행자와 같이 쓰던 여행은 내 결제 기록만 지우고, 내 자리는 '탈퇴한 동행자'로 남긴다 (정산 계산이 깨지지 않게).
  // - 설정·계정 연결·예약 메일·로그인·세션을 모두 지운다.
  app.delete('/api/v1/me', async (req) => {
    const u = uid(req);
    if ((req.body as { confirm?: string } | undefined)?.confirm !== 'DELETE') throw new HttpError(400, 'confirm_required', "확인 문구 confirm: 'DELETE'가 필요합니다");
    const { deletedTrips, leftSharedTrips } = await deleteAccount(u);
    return { deleted: true, deletedTrips, leftSharedTrips };
  });

  /** 계정 삭제 본체 (본인 요청과 운영자 처리가 같이 쓴다). 같이 쓰던 여행을 먼저 저장하므로, 중간에 실패해도 계정이 남아 다시 할 수 있다. */
  async function deleteAccount(u: string) {
    const { solo, shared } = tripsOf(u);
    let payments = solo.reduce((n, id) => n + paymentsOf(trips.get(id)!, u).length, 0);
    try {
      for (const id of shared) {
        const s = trips.get(id)!;
        payments += wipePayments(s, u);
        const state = s.ledger.exportState();
        state.trip.members = state.trip.members.map((m) => (m.id === u ? { ...m, name: '탈퇴한 동행자' } : m));
        const next = makeState(id, TripLedger.fromState(state, { fx, now }), persistTrip(s), s.storedVersion);
        next.storedTxIds = s.storedTxIds;
        next.joined.delete(u);
      }
      if (shared.length) await save(shared, []);
    } catch (e) {
      await rollback(shared, []);
      throw e;
    }
    await store.deleteUser(u, solo);
    deletedUsers.add(u);
    for (const k of [...idem.keys()]) if (k.startsWith(`${u}:`)) idem.delete(k);
    forgetTrips(solo);
    consents.delete(u);
    retention.delete(u);
    for (const [id, c] of connections) if (c.userId === u) connections.delete(id);
    return { deletedTrips: solo.length, leftSharedTrips: shared.length, payments };
  }

  // ───────── 운영자용 계정 삭제 (이메일로 온 삭제 요청 처리) ─────────
  // 사용법: docs/admin-account-delete.md. 이메일은 서버 기록에 남지 않게 주소(URL)가 아니라 본문으로만 받는다.
  const adminKey = opts.adminKey ?? process.env.ADMIN_KEY ?? '';
  if (adminKey && adminKey.length < 32) throw new Error('ADMIN_KEY는 32자 이상이어야 합니다');
  const adminFails = new RateLimiter(10, 10 * 60_000);
  const sha = (v: string) => createHash('sha256').update(v).digest();
  const requireAdmin = async (req: FastifyRequest) => {
    if (!adminKey) throw new HttpError(404, 'not_found', '없는 주소입니다');
    const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1].trim() ?? '';
    if (timingSafeEqual(sha(token), sha(adminKey))) return;
    if (adminFails.hit(clientIp(req))) throw new HttpError(429, 'too_many_requests', '요청이 너무 많아요. 잠시 뒤 다시 시도하세요');
    throw new HttpError(401, 'unauthorized', '운영자 키가 맞지 않습니다');
  };
  const adminTarget = async (req: FastifyRequest) => {
    const email = String((req.body as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase();
    if (!email) throw new HttpError(400, 'bad_request', '이메일이 필요합니다');
    const user = await store.userByEmail(email);
    if (!user) throw new HttpError(404, 'not_found', '이 이메일로 가입한 계정이 없습니다');
    return user;
  };
  /** 일부 삭제 항목: 혼자 쓰던 여행 / 내 결제 기록 / 예약 메일 주소와 받은 예약 / 돌아보기·계획 설정 / 계정 연결. */
  const PARTS = ['trips', 'payments', 'inbox', 'recaps', 'connections'];

  app.post('/api/v1/admin/accounts/preview', { preHandler: requireAdmin }, async (req) => {
    const user = await adminTarget(req);
    const { solo, shared } = tripsOf(user.id);
    return {
      userId: user.id,
      createdAt: user.createdAt,
      trips: solo.length,
      sharedTrips: shared.length,
      payments: [...solo, ...shared].reduce((n, id) => n + paymentsOf(trips.get(id)!, user.id).length, 0),
      inbox: (await store.inboxItems(user.id)).length,
      hasInboxAddress: !!(await store.inboxAddress(user.id)),
      recaps: await store.countUserDocs(user.id),
      connections: [...connections.values()].filter((c) => c.userId === user.id).length,
    };
  });

  app.post('/api/v1/admin/accounts/delete', { preHandler: requireAdmin }, async (req) => {
    const b = (req.body ?? {}) as { userId?: string; confirm?: string; parts?: unknown };
    if (b.confirm !== 'DELETE') throw new HttpError(400, 'confirm_required', "확인 문구 confirm: 'DELETE'가 필요합니다");
    // parts를 빠뜨리거나 잘못 적었을 때 계정 전체가 지워지지 않게, 전체 삭제도 'account'라고 적어야 한다
    const parts = Array.isArray(b.parts) ? [...new Set(b.parts.map(String))] : [];
    const whole = parts.length === 1 && parts[0] === 'account';
    if (!parts.length || (!whole && parts.some((p) => !PARTS.includes(p)))) throw new HttpError(400, 'bad_request', `parts는 ['account'] 또는 ${PARTS.join(', ')} 중에서 골라야 합니다`);
    const user = await adminTarget(req);
    const u = user.id;
    if (b.userId !== u) throw new HttpError(409, 'preview_required', '미리보기에서 받은 userId가 이 이메일의 계정과 다릅니다. 미리보기부터 다시 하세요');

    const action: AdminActionRecord = { id: `adm_${randomBytes(8).toString('hex')}`, scope: parts, status: 'started', counts: null, createdAt: now() };
    await store.putAdminAction(action);
    const counts: Record<string, number> = {};
    if (whole) Object.assign(counts, await deleteAccount(u));
    else {
      if (parts.includes('trips')) {
        const { solo } = tripsOf(u);
        counts.trips = await store.deleteTrips(solo);
        forgetTrips(solo);
      }
      if (parts.includes('payments') || parts.includes('connections')) {
        const { solo, shared } = tripsOf(u);
        const ids = parts.includes('payments') ? [...solo, ...shared] : [];
        try {
          if (parts.includes('payments')) counts.payments = ids.reduce((n, id) => n + wipePayments(trips.get(id)!, u), 0);
          if (parts.includes('connections')) {
            const mine = [...connections].filter(([, c]) => c.userId === u);
            for (const [id] of mine) connections.delete(id);
            counts.connections = mine.length;
          }
          await save(ids, parts.includes('connections') ? [u] : []);
        } catch (e) {
          await rollback(ids, [u]);
          throw e;
        }
      }
      if (parts.includes('inbox')) counts.inbox = await store.deleteInbox(u);
      if (parts.includes('recaps')) counts.recaps = await store.deleteUserDocs(u);
    }
    await store.putAdminAction({ ...action, status: 'done', counts });
    return { deleted: true, actionId: action.id, parts, counts };
  });

  /** 처리 기록 (개인정보 없음). */
  app.get('/api/v1/admin/actions', { preHandler: requireAdmin }, async () => ({ items: await store.adminActions() }));

  // ───────── 로그인 ─────────
  // 토큰은 응답 본문으로만 준다. 앱은 리프레시 토큰을 기기 보안 저장소(Keychain/Keystore)에 둔다.
  app.post('/api/v1/auth/signup', async (req, reply) => reply.code(201).send(await auth.signup((req.body ?? {}) as Record<string, string>)));
  app.post('/api/v1/auth/login', async (req) => auth.login((req.body ?? {}) as Record<string, string>));
  app.post('/api/v1/auth/refresh', async (req) => auth.refresh((req.body as { refreshToken?: string } | undefined)?.refreshToken));
  app.post('/api/v1/auth/logout', async (req, reply) => {
    await auth.logout((req.body as { refreshToken?: string } | undefined)?.refreshToken);
    return reply.code(204).send();
  });

  // 소셜 로그인 (카카오·애플·구글): 앱이 제공자 SDK로 받은 토큰을 확인한다. 지금은 테스트용 확인기만 있다.
  app.post('/api/v1/auth/social', async (req, reply) => {
    const r = await auth.socialLogin((req.body ?? {}) as Record<string, string>);
    return reply.code(r.created ? 201 : 200).send(r);
  });
  // 비밀번호 재설정: 가입 여부와 상관없이 같은 응답
  app.post('/api/v1/auth/password/forgot', async (req, reply) => {
    await auth.forgotPassword((req.body ?? {}) as Record<string, string>);
    return reply.code(202).send({ sent: true });
  });
  app.post('/api/v1/auth/password/reset', async (req) => auth.resetPassword((req.body ?? {}) as Record<string, string>));
  // 비밀번호 바꾸기: 새 토큰을 돌려주므로 멱등성 저장소에 남지 않는 /auth/ 아래에 둔다
  app.post('/api/v1/auth/password/change', async (req) => auth.changePassword(userOf(req), (req.body ?? {}) as Record<string, string>));
  // 개발 모드: 보낸 메일 보기 (실제 메일 발송 연동 전 테스트용)
  if (!production && mailer instanceof DevMailer)
    app.get('/api/v1/auth/dev/mail', async (req) => {
      const to = String((req.query as { to?: string }).to ?? '').toLowerCase();
      return { items: mailer.sent.filter((m) => !to || m.to === to).reverse() };
    });

  app.get('/api/v1/me/login-methods', async (req) => auth.loginMethods(uid(req)));
  app.post('/api/v1/me/identities', async (req) => auth.linkIdentity(uid(req), (req.body ?? {}) as Record<string, string>));
  app.delete('/api/v1/me/identities/:provider', async (req) => auth.unlinkIdentity(uid(req), (req.params as { provider: string }).provider));

  app.get('/api/v1/me', async (req) => {
    const u = uid(req);
    const user = await auth.user(u);
    const myTrips = [...trips.values()].filter((s) => s.ledger.trip.members.some((m) => m.id === u)).map((s) => ({ tripId: s.ledger.trip.tripId, name: s.ledger.trip.name, startDate: s.ledger.trip.startDate, days: s.ledger.trip.days }));
    return { user: user ?? { id: u, email: null, name: u, createdAt: null }, trips: myTrips, storage: store.kind };
  });

  /** 모든 기기에서 로그아웃 (리프레시 토큰 전부 폐기). */
  app.post('/api/v1/me/logout-all', async (req) => ({ revokedSessions: await auth.logoutAll(uid(req)) }));

  return app;
}

type Req = FastifyRequest & { userId: string; idemKey?: string; dirtyTrips: Set<string>; dirtyUsers: Set<string> };
