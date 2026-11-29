/**
 * Travel One REST API v1 (설계 문서 4절).
 *
 * - 기본 경로 /api/v1, Bearer 토큰 인증 (개발용 토큰 → 사용자 매핑, 운영은 OAuth 2.0으로 교체).
 * - 쓰기 요청은 Idempotency-Key 필수, 수정·삭제는 If-Match: <version>.
 * - 금액은 최소 단위 정수.
 * - 저장소는 1단계 전까지 메모리 (PostgreSQL 이전 예정). 서버는 동행자 공동 경비의 원본이다.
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
  refundGuide,
  findSecretFields,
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

export interface AppOptions {
  /** 토큰 → userId. 없으면 'dev-<userId>' 형식의 개발용 토큰을 받는다. */
  tokens?: Record<string, string>;
  fx?: FxRateProvider;
  now?: () => string;
  logger?: boolean;
  /** 연결 가능한 사이트·서비스 목록 (기본: 예시 커넥터). */
  connectors?: ServiceConnector[];
}

interface TripState {
  ledger: TripLedger;
  replanner: ItineraryReplanner;
  proposals: Map<string, { proposal: ReplanProposal; status: 'open' | 'applied' | 'rejected' }>;
  /** 변경 피드: seq → 거래 id (동행자 동기화). */
  changes: Array<{ seq: number; transactionId: string }>;
  paidTransfers: Array<{ from: string; to: string; amount: number; at: string; by: string }>;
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

export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });
  const fx = opts.fx ?? new StaticFxRates({ 'JPY/KRW': 9.0, 'USD/KRW': 1380, 'EUR/KRW': 1500 });
  const now = opts.now ?? (() => new Date().toISOString());
  const trips = new Map<string, TripState>();
  const txIndex = new Map<string, string>(); // txId → tripId
  const idem = new Map<string, { status: number; body: unknown }>();
  const consents = new Map<string, ConsentSettings>();
  const retention = new Map<string, number>();
  const jobs = new Map<string, Job>();
  const connectors = new Map((opts.connectors ?? SAMPLE_CONNECTORS).map((c) => [c.id, c] as const));
  /** 서버는 연결 메타데이터만 저장한다. 비밀번호·토큰은 기기 보안 저장소에만 있다. */
  const connections = new Map<string, Omit<ServiceConnection, 'secretRef'> & { hasDeviceSecret: boolean }>();
  let connSeq = 0;
  const redactor = new PiiRedactor();
  const parser = new SignalParser();
  const forecastEngine = new BudgetForecastEngine();
  let tripSeq = 0;
  let jobSeq = 0;

  // ───────── 인증·멱등성 ─────────
  const userOf = (req: FastifyRequest): string => {
    const h = req.headers.authorization ?? '';
    const m = h.match(/^Bearer\s+(.+)$/i);
    if (!m) throw new HttpError(401, 'unauthorized', 'Bearer 토큰이 필요합니다');
    const token = m[1].trim();
    if (opts.tokens) {
      const u = opts.tokens[token];
      if (!u) throw new HttpError(401, 'unauthorized', '유효하지 않은 토큰');
      return u;
    }
    if (!token.startsWith('dev-')) throw new HttpError(401, 'unauthorized', '개발 모드 토큰은 dev-<userId> 형식입니다');
    return token.slice(4);
  };

  const consentOf = (u: string): ConsentSettings => {
    let c = consents.get(u);
    if (!c) consents.set(u, (c = { ...DEFAULT_CONSENTS }));
    return c;
  };

  app.addHook('onRequest', async (req) => {
    (req as FastifyRequest & { userId: string }).userId = userOf(req);
  });

  const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  app.addHook('preHandler', async (req, reply) => {
    if (!WRITE.has(req.method)) return;
    const key = req.headers['idempotency-key'];
    if (!key || Array.isArray(key)) throw new HttpError(400, 'idempotency_key_required', '쓰기 요청에는 Idempotency-Key 헤더가 필요합니다');
    const k = `${uid(req)}:${req.method}:${req.url}:${key}`;
    const prev = idem.get(k);
    if (prev) {
      reply.header('Idempotent-Replay', 'true');
      return reply.code(prev.status).send(prev.body);
    }
    (req as FastifyRequest & { idemKey: string }).idemKey = k;
  });
  app.addHook('onSend', async (req, reply, payload) => {
    const k = (req as FastifyRequest & { idemKey?: string }).idemKey;
    if (k && reply.statusCode < 500 && !idem.has(k)) {
      let body: unknown = payload;
      try {
        body = typeof payload === 'string' && String(reply.getHeader('content-type') ?? '').includes('json') ? JSON.parse(payload) : payload;
      } catch {
        /* keep raw */
      }
      idem.set(k, { status: reply.statusCode, body });
    }
    return payload;
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message, ...err.extra });
    if (err instanceof VersionConflictError) {
      const tripId = txIndex.get(err.transactionId);
      const t = tripId ? trips.get(tripId)?.ledger.find(err.transactionId) : undefined;
      return reply.code(409).send({ error: 'version_conflict', message: err.message, current: t ? serialize(trips.get(tripId!)!.ledger, t) : null });
    }
    if (err instanceof NotFoundError) return reply.code(404).send({ error: 'not_found', message: err.message });
    if (err instanceof InvalidTransitionError) return reply.code(422).send({ error: 'invalid_transition', message: err.message });
    if (err instanceof ApprovalRequiredError) return reply.code(409).send({ error: 'approval_required', message: err.message, items: err.items });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    return reply.code(status).send({ error: status === 500 ? 'internal' : 'bad_request', message: (err as Error).message });
  });

  // ───────── 도우미 ─────────
  const uid = (req: FastifyRequest) => (req as FastifyRequest & { userId: string }).userId;

  const tripFor = (req: FastifyRequest, tripId: string): TripState => {
    const s = trips.get(tripId);
    if (!s) throw new HttpError(404, 'not_found', `여행 없음: ${tripId}`);
    if (!s.ledger.trip.members.some((m) => m.id === uid(req))) throw new HttpError(403, 'forbidden', '이 여행의 멤버가 아닙니다');
    return s;
  };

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
    const state: TripState = { ledger, replanner: new ItineraryReplanner(forecastEngine), proposals: new Map(), changes: [], paidTransfers: [] };
    let seq = 0;
    ledger.subscribe((e) => {
      if (e.transactionId) {
        txIndex.set(e.transactionId, tripId);
        state.changes.push({ seq: ++seq, transactionId: e.transactionId });
      }
    });
    trips.set(tripId, state);
    return reply.code(201).send({ trip, budget: ledger.budget });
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
    const { format, content } = req.body as { format: 'csv' | 'pdf'; content: string };
    if (format !== 'csv') throw new HttpError(415, 'unsupported_format', 'PDF 명세서는 1단계에서 지원합니다 (현재 CSV만)');
    const job: Job = { id: `job-${++jobSeq}`, status: 'completed', results: [] };
    const lines = String(content ?? '').trim().split(/\r?\n/).slice(1);
    lines.forEach((line, i) => {
      const [date, merchant, currency, amount, baseAmount, card, extId] = line.split(',').map((x) => x?.trim());
      if (!date || !merchant || !currency || !amount) {
        job.results.push({ line: i + 2, action: 'rejected', error: '필수 열 누락' });
        return;
      }
      const sig: PaymentSignal = {
        source: 'statement',
        kind: 'capture',
        merchantName: merchant,
        currency,
        amount: toMinor(Number(amount), currency),
        confirmedBaseAmount: baseAmount ? toMinor(Number(baseAmount), s.ledger.trip.baseCurrency) : undefined,
        maskedCard: card || undefined,
        externalTransactionId: extId || undefined,
        occurredAt: date.includes('T') ? date : `${date}T12:00:00Z`,
      };
      const r = ingestAs(s, u, sig);
      job.results.push({ line: i + 2, action: r.action, transactionId: r.transaction?.transactionId, error: r.action === 'rejected' ? r.reason : undefined });
    });
    trackNew(tripId, s);
    jobs.set(job.id, job);
    return reply.code(202).send({ jobId: job.id, status: job.status });
  });

  app.get('/api/v1/jobs/:jobId', async (req) => {
    const j = jobs.get((req.params as { jobId: string }).jobId);
    if (!j) throw new HttpError(404, 'not_found', '작업 없음');
    return j;
  });

  /** 공유된 예약 확인 이메일 분석. 본문은 분석 후 저장하지 않는다. */
  app.post('/api/v1/trips/:tripId/emails/parse', async (req, reply) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const { subject = '', body = '', receivedAt = now(), bookingId } = req.body as { subject?: string; body?: string; receivedAt?: string; bookingId?: string };
    const text = `${subject}\n${body}`;
    const parsed = parser.parse(text, { source: 'email', receivedAt });
    if (!parsed.signal) return reply.code(422).send({ error: 'unparseable', missing: parsed.missing });
    const conf = text.match(/예약\s*번호\s*[:#]?\s*([A-Z0-9-]{4,})/i)?.[1];
    const merchant = subject.replace(/\[[^\]]*\]|예약\s*(확인|완료)|확정/g, '').trim() || parsed.signal.merchantName;
    const sig: PaymentSignal = { ...parsed.signal, kind: 'purchase', merchantName: merchant, externalTransactionId: conf ?? parsed.signal.externalTransactionId, linkedBookingId: bookingId };
    const r = ingestAs(s, u, sig);
    trackNew(tripId, s);
    return reply.code(201).send({ parsed: { ...sig, rawHash: undefined }, ...ingestResult(s, u, r) });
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
    const b = req.body as { connectorId: string; authMethod: AuthMethod; accountLabel: string; hasDeviceSecret?: boolean; scopes?: string[]; expiresAt?: string | null };
    const c = connectors.get(b?.connectorId);
    if (!c) throw new HttpError(404, 'not_found', `등록되지 않은 서비스: ${b?.connectorId}`);
    const allowed = allowedAuthMethods(c);
    if (!allowed.includes(b.authMethod)) throw new HttpError(422, 'auth_method_not_allowed', `${c.name}에서 허용하지 않는 방식: ${b.authMethod} (허용: ${allowed.join(', ')})`);
    const best = preferredAuthMethod(c);
    if (b.authMethod === 'password' && best !== 'password') throw new HttpError(422, 'safer_method_available', `${c.name}은 ${best} 로그인을 사용하세요`);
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
    };
    connections.set(conn.connectionId, conn);
    return reply.code(201).send(conn);
  });

  app.delete('/api/v1/me/connections/:id', async (req) => {
    const { id } = req.params as { id: string };
    const c = connections.get(id);
    if (!c || c.userId !== uid(req)) throw new HttpError(404, 'not_found', '연결 없음');
    connections.delete(id);
    return { connectionId: id, disconnected: true, note: '기기 보안 저장소의 비밀값은 앱이 함께 삭제합니다' };
  });

  app.get('/api/v1/me/consents', async (req) => ({ consents: consentOf(uid(req)), rawRetentionDays: retention.get(uid(req)) ?? 90 }));

  app.put('/api/v1/me/consents', async (req) => {
    const u = uid(req);
    const { consents: c, rawRetentionDays } = req.body as { consents?: Partial<ConsentSettings>; rawRetentionDays?: number };
    const cur = consentOf(u);
    for (const [k, v] of Object.entries(c ?? {})) {
      if (!PAYMENT_SOURCES.includes(k as PaymentSource)) throw new HttpError(400, 'bad_request', `알 수 없는 출처: ${k}`);
      if (v === false && cur[k as PaymentSource]) revoke(u, k as PaymentSource);
      cur[k as PaymentSource] = !!v;
    }
    if (rawRetentionDays != null) retention.set(u, rawRetentionDays);
    return { consents: cur, rawRetentionDays: retention.get(u) ?? 90 };
  });

  function revoke(u: string, source: PaymentSource): number {
    consentOf(u)[source] = false;
    let n = 0;
    for (const s of trips.values()) if (s.ledger.trip.members.some((m) => m.id === u)) n += s.ledger.purgeRaw(source, u);
    return n;
  }

  app.delete('/api/v1/me/consents/:source', async (req) => {
    const { source } = req.params as { source: PaymentSource };
    if (!PAYMENT_SOURCES.includes(source)) throw new HttpError(400, 'bad_request', `알 수 없는 출처: ${source}`);
    return { source, revoked: true, purgedRawSignals: revoke(uid(req), source) };
  });

  app.delete('/api/v1/trips/:tripId/payment-data', async (req) => {
    const { tripId } = req.params as { tripId: string };
    const s = tripFor(req, tripId);
    const u = uid(req);
    const before = s.ledger.list({ includeDeleted: true }).filter((t) => t.userId === u).map((t) => t.transactionId);
    s.ledger.wipePaymentData(u);
    for (const id of before) txIndex.delete(id);
    s.changes = s.changes.filter((c) => !before.includes(c.transactionId));
    return { deletedTransactions: before.length };
  });

  return app;
}
