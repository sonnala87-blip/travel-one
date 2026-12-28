/**
 * TripLedger: 한 여행의 결제 도메인 집합체.
 *
 * 모든 신호는 "정규화 → 중복 판단 → 상태 전이 → 예산 재계산" 순서로 처리되며,
 * 한 거래는 예산에 한 번만, 한 가지 금액으로 들어간다 (설계 문서 7절).
 *
 * 같은 클래스를 기기(오프라인 즉시 계산)와 서버(동행자 동기화의 원본)가 같이 쓴다.
 */

import type { ItinerarySnapshot } from './tripEdit.js';
import { bookingToLedger, type ParsedBookingEmail } from './bookingEmail.js';
import { convertToBase, type FxRateProvider } from './money.js';
import { classifyCategory, type CategoryRule } from './normalize.js';
import { PiiRedactor } from './pii.js';
import {
  AUTO_MERGE_THRESHOLD,
  LOW_CONFIDENCE_THRESHOLD,
  REVIEW_THRESHOLD,
  SOURCE_PRIORITY,
  duplicateScore,
  localDate,
  localDayIndex,
  signalFingerprint,
  travelRelevance,
} from './reconcile.js';
import { equalSplit, scaleSplits, settle, type SettlementResult } from './settlement.js';
import { TransactionStateMachine } from './stateMachine.js';
import { layoutStops } from './tripSetup.js';
import {
  ASSET_MOVEMENT_TYPES,
  HOLD_TYPES,
  PAYMENT_SOURCES,
  type ConsentSettings,
  type IngestResult,
  type ItineraryItem,
  type PaymentSignal,
  type PaymentSource,
  type PaymentStatus,
  type PrivacySettings,
  type ScheduledPayment,
  type ShareSplit,
  type Transaction,
  type TransactionType,
  type Trip,
  type TripMember,
  type TripBudget,
  type UserOverride,
  type Wallet,
} from './types.js';
import { InsufficientBalanceError, WalletService } from './wallet.js';

export class VersionConflictError extends Error {
  constructor(
    readonly transactionId: string,
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`버전 충돌: ${transactionId} (요청 ${expected}, 현재 ${actual})`);
  }
}

export class NotFoundError extends Error {}

/** 나눌 수 있는 신호 종류 (결제 자체를 알리는 신호). */
const SPLITTABLE_KINDS = new Set(['auth', 'purchase', 'preauth', 'deposit']);

export interface StoredSignal {
  id: string;
  source: PaymentSource;
  kind: string;
  receivedAt: string;
  fingerprint: string;
  /** 기기 내 암호화 원문 참조. 권한 철회·보존 기간 만료 시 null. */
  rawRef: string | null;
  transactionId: string | null;
  /** 신호를 올린 사용자. */
  userId: string;
}

export interface LedgerEvent {
  type: 'transaction.changed' | 'transaction.created' | 'budget.changed' | 'data.wiped' | 'consent.revoked';
  transactionId?: string;
  seq: number;
}

export interface LedgerOptions {
  trip: Trip;
  budget: TripBudget;
  /** 이 원장을 보는 사용자 (개인 예산 기준). */
  userId: string;
  fx: FxRateProvider;
  itinerary?: ItineraryItem[];
  scheduledPayments?: ScheduledPayment[];
  privacy?: Partial<PrivacySettings>;
  categoryRules?: CategoryRule[];
  now?: () => string;
  idPrefix?: string;
}

export const LEDGER_STATE_VERSION = 1;

/** TripLedger.exportState()의 형태. JSON으로 저장해도 그대로 복원된다. */
export interface LedgerState {
  schemaVersion: number;
  trip: Trip;
  budget: TripBudget;
  userId: string;
  itinerary: ItineraryItem[];
  /** 지금까지 쓴 일정 번호 (예전 저장본에는 없다). */
  itinSeq?: number;
  scheduledPayments: ScheduledPayment[];
  privacy: PrivacySettings;
  categoryRules: CategoryRule[];
  idPrefix: string;
  seq: number;
  eventSeq: number;
  todayOverride: number | null;
  transactions: Transaction[];
  signals: StoredSignal[];
  seen: string[];
  deferred: PaymentSignal[];
  wallets: Wallet[];
}

export interface DailyPlanDay {
  day: number;
  date: string;
  limit: number;
  /** 이 날만 따로 정한 예산인지. */
  custom: boolean;
  spent: number;
  /** 아직 안 낸 일정 예상 비용. */
  planned: number;
  when: 'past' | 'today' | 'future';
  level: 'ok' | 'warn' | 'over' | 'none';
}

export interface BudgetSummary {
  baseCurrency: string;
  total: number;
  reserve: number;
  /** 실제 지출 = 확정 + 미확정 유효 승인 − 환불 (개인 분담 기준). */
  actualSpent: number;
  confirmedSpent: number;
  authorizedSpent: number;
  refunded: number;
  /** 보증금·임시 승인 (실제 지출 제외, 보류 중). */
  onHold: number;
  remaining: number;
  scheduled: number;
  essentialUpcoming: number;
  freeToSpend: number;
  byCategory: Record<string, number>;
  byDay: number[];
  needsReviewCount: number;
  alerts: string[];
}

const DEFAULT_CONSENTS: ConsentSettings = {
  notification: true,
  sms: false,
  in_app: true,
  email: true,
  receipt: true,
  statement: true,
  bank_api: false,
  manual: true,
};

const NOT_COUNTED: PaymentStatus[] = ['voided', 'released', 'excluded', 'needs_review'];

export class TripLedger {
  trip: Trip;
  budget: TripBudget;
  readonly userId: string;
  fx: FxRateProvider;
  itinerary: ItineraryItem[];
  private itinSeq = 0;
  scheduledPayments: ScheduledPayment[];
  privacy: PrivacySettings;
  categoryRules: CategoryRule[];
  readonly wallets = new WalletService();

  private txs = new Map<string, Transaction>();
  private signals: StoredSignal[] = [];
  private seen = new Set<string>();
  /** 승인보다 먼저 온 취소 신호 (순서 뒤바뀜). */
  private deferred: PaymentSignal[] = [];
  private seq = 0;
  private eventSeq = 0;
  private listeners: Array<(e: LedgerEvent) => void> = [];
  private redactor = new PiiRedactor();
  private nowFn: () => string;
  private idPrefix: string;
  /** 테스트·시뮬레이터용 '오늘' 일차 강제 지정. */
  todayOverride: number | null = null;

  constructor(opts: LedgerOptions) {
    this.trip = opts.trip;
    this.budget = opts.budget;
    this.userId = opts.userId;
    this.fx = opts.fx;
    this.itinerary = opts.itinerary ?? [];
    this.scheduledPayments = opts.scheduledPayments ?? [];
    this.privacy = {
      consents: { ...DEFAULT_CONSENTS, ...(opts.privacy?.consents ?? {}) },
      rawRetentionDays: opts.privacy?.rawRetentionDays ?? 90,
      shareScope: opts.privacy?.shareScope ?? 'shared_only',
    };
    this.categoryRules = opts.categoryRules ?? [];
    this.nowFn = opts.now ?? (() => new Date().toISOString());
    this.idPrefix = opts.idPrefix ?? 'tx';
  }

  // ───────────────────────── 조회 ─────────────────────────

  now(): string {
    return this.nowFn();
  }

  get today(): number {
    if (this.todayOverride != null) return this.todayOverride;
    return Math.max(0, Math.min(this.trip.days, localDayIndex(this.trip, this.now())));
  }

  get(id: string): Transaction {
    const t = this.txs.get(id);
    if (!t) throw new NotFoundError(`거래 없음: ${id}`);
    return t;
  }

  find(id: string): Transaction | undefined {
    return this.txs.get(id);
  }

  list(filter: { includeDeleted?: boolean; status?: PaymentStatus; type?: TransactionType; category?: string; needsReview?: boolean; memberId?: string } = {}): Transaction[] {
    return [...this.txs.values()].filter((t) => {
      if (!filter.includeDeleted && t.deletedAt) return false;
      if (filter.status && t.paymentStatus !== filter.status) return false;
      if (filter.type && t.transactionType !== filter.type) return false;
      if (filter.category && this.categoryOf(t) !== filter.category) return false;
      if (filter.needsReview && t.paymentStatus !== 'needs_review') return false;
      if (filter.memberId && t.userId !== filter.memberId && t.payerId !== filter.memberId) return false;
      return true;
    });
  }

  storedSignals(): readonly StoredSignal[] {
    return this.signals;
  }

  subscribe(fn: (e: LedgerEvent) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  categoryOf(t: Transaction): string {
    return t.override.category ?? t.expenseCategory;
  }

  merchantOf(t: Transaction): string {
    return t.override.merchantName ?? t.merchantName;
  }

  dateOf(t: Transaction): string {
    return t.override.transactionDate ?? t.transactionDate;
  }

  // ───────────────────────── 예산 계산 (7.5) ─────────────────────────

  /** 거래의 유효 금액 (여행 전체 기준, 기준통화). 한 거래에 금액은 하나만. */
  effectiveAmount(t: Transaction): number {
    if (t.deletedAt) return 0;
    if (!(t.override.budgetInclusion ?? t.budgetInclusionFlag)) return 0;
    if (ASSET_MOVEMENT_TYPES.includes(t.transactionType)) return 0;
    if (HOLD_TYPES.includes(t.transactionType)) return 0;
    if (NOT_COUNTED.includes(t.paymentStatus)) return 0;
    if (t.refundOf) {
      const p = this.txs.get(t.refundOf);
      if (!p || p.deletedAt || !(p.override.budgetInclusion ?? p.budgetInclusionFlag) || NOT_COUNTED.includes(p.paymentStatus)) return 0;
    }
    return t.override.baseAmount ?? t.confirmedBaseAmount ?? t.estimatedBaseAmount;
  }

  /** 공동 경비 분담 (환불 반영 전 원래 금액 기준 splits). */
  private splitsOf(t: Transaction, amount: number): ShareSplit[] {
    const base = t.refundOf ? this.txs.get(t.refundOf) : t;
    const splits = base?.splits;
    const memberIds = this.trip.members.map((m) => m.id);
    if (splits?.length) return scaleSplits(splits, amount, t.payerId);
    return equalSplit(amount, memberIds, t.payerId);
  }

  isShared(t: Transaction): boolean {
    return t.override.shared ?? t.sharedExpenseFlag;
  }

  /** 개인 예산에 들어가는 금액: 공동 경비는 본인 분담액만. */
  personalAmount(t: Transaction, userId = this.userId): number {
    const v = this.effectiveAmount(t);
    if (!v) return 0;
    if (this.isShared(t)) return this.splitsOf(t, v).find((s) => s.memberId === userId)?.amount ?? 0;
    return t.userId === userId ? v : 0;
  }

  private isLinked(t: Transaction): boolean {
    if (t.linkedBookingId || t.linkedItineraryId) return true;
    if (t.refundOf) {
      const p = this.txs.get(t.refundOf);
      return !!(p && (p.linkedBookingId || p.linkedItineraryId));
    }
    return false;
  }

  /** 지난 일자의 재량 지출 (일정에 없던 지출). */
  discretionaryByDay(userId = this.userId): number[] {
    const out = new Array<number>(this.trip.days).fill(0);
    for (const t of this.txs.values()) {
      const v = this.personalAmount(t, userId);
      if (!v || this.isLinked(t)) continue;
      const d = localDayIndex(this.trip, this.dateOf(t));
      if (d >= 0 && d < this.trip.days) out[d] += v;
    }
    return out;
  }

  summary(userId = this.userId): BudgetSummary {
    const b = this.budget;
    let actual = 0;
    let confirmed = 0;
    let authorized = 0;
    let refunded = 0;
    let onHold = 0;
    const byCategory: Record<string, number> = {};
    const byDay = new Array<number>(this.trip.days).fill(0);
    for (const t of this.txs.values()) {
      if (!t.deletedAt && HOLD_TYPES.includes(t.transactionType) && t.paymentStatus === 'authorized') {
        if (!this.isShared(t) ? t.userId === userId : true) onHold += t.estimatedBaseAmount;
      }
      const v = this.personalAmount(t, userId);
      if (!v) continue;
      actual += v;
      if (v < 0) refunded += -v;
      else if (t.paymentStatus === 'authorized' && t.confirmedBaseAmount == null && t.override.baseAmount == null) authorized += v;
      else confirmed += v;
      const c = this.categoryOf(t);
      byCategory[c] = (byCategory[c] ?? 0) + v;
      const d = localDayIndex(this.trip, this.dateOf(t));
      if (d >= 0 && d < this.trip.days && !this.isLinked(t)) byDay[d] += v;
    }
    const today = this.today;
    const scheduled = this.scheduledPayments.reduce((a, p) => a + Math.max(0, p.amount - p.paidAmount), 0);
    const scheduledItins = new Set(this.scheduledPayments.filter((p) => p.amount - p.paidAmount > 0 && p.linkedItineraryId).map((p) => p.linkedItineraryId));
    const essentialUpcoming = this.itinerary
      .filter((i) => i.essential !== false && !i.isPaid && i.day >= today && !scheduledItins.has(i.id))
      .reduce((a, i) => a + i.estimatedCost, 0);
    const remaining = b.total - actual;
    const freeToSpend = remaining - scheduled - essentialUpcoming - b.reserve;

    const alerts: string[] = [];
    for (const [c, lim] of Object.entries(b.categories)) {
      const v = byCategory[c] ?? 0;
      if (lim > 0 && v >= lim) alerts.push(`${c} 예산 초과 (${Math.round((v / lim) * 100)}%)`);
      else if (lim > 0 && v >= 0.8 * lim) alerts.push(`${c} 예산 ${Math.round((v / lim) * 100)}% 사용`);
    }
    if (today < this.trip.days) {
      const dayKey = this.dayIso(today);
      const lim = b.daily[dayKey] ?? b.defaultDaily;
      if (lim > 0 && byDay[today] >= lim) alerts.push('오늘 예산 초과');
      else if (lim > 0 && byDay[today] >= 0.8 * lim) alerts.push('오늘 예산 80% 사용');
    }
    if (freeToSpend < 0) alerts.push('자유 사용 가능 예산이 바닥났습니다');

    return {
      baseCurrency: this.trip.baseCurrency,
      total: b.total,
      reserve: b.reserve,
      actualSpent: actual,
      confirmedSpent: confirmed,
      authorizedSpent: authorized,
      refunded,
      onHold,
      remaining,
      scheduled,
      essentialUpcoming,
      freeToSpend,
      byCategory,
      byDay,
      needsReviewCount: this.list({ needsReview: true }).length,
      alerts,
    };
  }

  /**
   * 날짜별 예산 달력: 하루 예산(따로 정했으면 그 값, 아니면 기본값), 쓴 돈(내 분담, 예약 결제 제외), 남은 일정 예상 비용.
   * level: 80% 이상 warn, 넘으면 over, 예산 0이면 none.
   */
  dailyPlan(userId = this.userId): DailyPlanDay[] {
    const sum = this.summary(userId);
    const today = this.today;
    const out: DailyPlanDay[] = [];
    for (let d = 0; d < this.trip.days; d++) {
      const date = this.dayIso(d);
      const custom = Object.prototype.hasOwnProperty.call(this.budget.daily, date);
      const limit = custom ? this.budget.daily[date] : this.budget.defaultDaily;
      const spent = sum.byDay[d] ?? 0;
      const planned = this.itinerary.filter((i) => i.day === d && !i.isPaid).reduce((a, i) => a + i.estimatedCost, 0);
      const level = limit <= 0 ? 'none' : spent > limit ? 'over' : spent >= 0.8 * limit ? 'warn' : 'ok';
      out.push({ day: d, date, limit, custom, spent, planned, when: d < today ? 'past' : d === today ? 'today' : 'future', level });
    }
    return out;
  }

  /** 하루 예산 따로 정하기. null이면 기본값으로 되돌린다. */
  setDailyBudget(date: string, amount: number | null): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜 형식이 올바르지 않습니다');
    if (amount != null && (!Number.isInteger(amount) || amount < 0)) throw new Error('예산은 0 이상의 숫자로 넣어 주세요');
    const daily = { ...this.budget.daily };
    if (amount == null) delete daily[date];
    else daily[date] = amount;
    this.budget = { ...this.budget, daily };
    this.emit('budget.changed');
  }

  dayIso(day: number): string {
    return new Date(Date.parse(`${this.trip.startDate}T00:00:00Z`) + day * 864e5).toISOString().slice(0, 10);
  }

  settlement(): SettlementResult {
    const memberIds = this.trip.members.map((m) => m.id);
    const groups = new Map<string, { amount: number; payerId: string; splits: ShareSplit[] | null }>();
    for (const t of this.txs.values()) {
      if (!this.isShared(t)) continue;
      const v = this.effectiveAmount(t);
      if (!v) continue;
      const rootId = t.refundOf ?? t.transactionId;
      const root = this.txs.get(rootId)!;
      const g = groups.get(rootId) ?? { amount: 0, payerId: root.payerId, splits: root.splits };
      g.amount += v;
      groups.set(rootId, g);
    }
    return settle(memberIds, [...groups.values()]);
  }

  // ───────────────────────── 수집 (7.1~7.3) ─────────────────────────

  private nextId(): string {
    return `${this.idPrefix}${++this.seq}`;
  }

  private emit(type: LedgerEvent['type'], transactionId?: string): void {
    const e: LedgerEvent = { type, transactionId, seq: ++this.eventSeq };
    for (const l of this.listeners) l(e);
  }

  private feeRate(card: string | null | undefined): number {
    const r = this.trip.foreignFeeRates;
    return (card ? r[card] : undefined) ?? r.default ?? 0;
  }

  private rateFor(sig: { currency: string; exchangeRate?: number; occurredAt: string }): number {
    if (sig.currency === this.trip.baseCurrency) return 1;
    return sig.exchangeRate ?? this.fx.rate(sig.currency, this.trip.baseCurrency, sig.occurredAt);
  }

  private toBase(amount: number, currency: string, rate: number, card: string | null, method: string): { total: number; fee: number } {
    const foreign = currency !== this.trip.baseCurrency;
    const fee = foreign && method === 'card' ? this.feeRate(card) : 0;
    const total = convertToBase(amount, currency, this.trip.baseCurrency, rate, fee);
    const noFee = convertToBase(amount, currency, this.trip.baseCurrency, rate, 0);
    return { total, fee: total - noFee };
  }

  private revise(t: Transaction, actor: 'system' | 'user', message: string, actorId?: string): void {
    t.version++;
    t.updatedAt = this.now();
    t.revisions.push({
      version: t.version,
      actor,
      actorId,
      message,
      at: t.updatedAt,
      snapshot: {
        status: t.paymentStatus,
        override: { ...t.override },
        deleted: !!t.deletedAt,
        estimatedBaseAmount: t.estimatedBaseAmount,
        confirmedBaseAmount: t.confirmedBaseAmount,
      },
    });
    this.emit('transaction.changed', t.transactionId);
  }

  private createTx(sig: PaymentSignal, signalId: string | null, init: Partial<Transaction>): Transaction {
    const now = this.now();
    const method = init.paymentMethod ?? sig.paymentMethod ?? 'card';
    const rate = init.exchangeRate ?? this.rateFor(sig);
    const conv = this.toBase(sig.amount, sig.currency, rate, sig.maskedCard ?? null, method);
    const t: Transaction = {
      transactionId: this.nextId(),
      tripId: this.trip.tripId,
      userId: this.actingUserId ?? this.userId,
      paymentSource: sig.source,
      paymentSources: [sig.source],
      externalTransactionId: sig.externalTransactionId ?? null,
      merchantName: sig.merchantName,
      merchantLocation: sig.merchantLocation ?? null,
      transactionDate: sig.occurredAt,
      originalCurrency: sig.currency,
      originalAmount: sig.amount,
      exchangeRate: rate,
      estimatedBaseAmount: conv.total,
      confirmedBaseAmount: null,
      transactionFee: conv.fee,
      paymentMethod: method,
      maskedCardIdentifier: sig.maskedCard ?? null,
      expenseCategory: sig.category ?? classifyCategory(sig.merchantName, this.categoryRules),
      expenseSubcategory: sig.subcategory ?? null,
      paymentStatus: 'captured',
      transactionType: 'purchase',
      linkedItineraryId: sig.linkedItineraryId ?? null,
      linkedBookingId: sig.linkedBookingId ?? null,
      receiptId: sig.source === 'receipt' ? signalId : null,
      sharedExpenseFlag: !!sig.shared,
      budgetInclusionFlag: true,
      detectionConfidence: 1,
      userModifiedFlag: false,
      originalDataReference: sig.rawRef ?? signalId,
      createdAt: now,
      updatedAt: now,
      version: 1,
      deletedAt: null,
      override: {},
      revisions: [],
      signalIds: signalId ? [signalId] : [],
      refundOf: null,
      refundedOriginalAmount: 0,
      refundedBaseAmount: 0,
      fxDifference: 0,
      pendingStatus: null,
      reviewReason: null,
      suspectedDuplicateOf: null,
      lineItems: sig.lineItems ?? null,
      payerId: sig.payerId ?? this.actingUserId ?? this.userId,
      splits: null,
      ...init,
    };
    t.revisions.push({
      version: 1,
      actor: sig.source === 'manual' ? 'user' : 'system',
      message: `생성 (${sig.source})`,
      at: now,
      snapshot: { status: t.paymentStatus, override: {}, deleted: false, estimatedBaseAmount: t.estimatedBaseAmount, confirmedBaseAmount: t.confirmedBaseAmount },
    });
    this.txs.set(t.transactionId, t);
    this.emit('transaction.created', t.transactionId);
    return t;
  }

  private byExternalId(extId: string | undefined): Transaction | undefined {
    if (!extId) return undefined;
    for (const t of this.txs.values()) if (t.externalTransactionId === extId && !t.refundOf && !t.deletedAt) return t;
    return undefined;
  }

  /** 취소·환불·확정 신호가 가리키는 원거래 찾기. */
  private findTarget(sig: PaymentSignal, statuses: PaymentStatus[]): Transaction | undefined {
    const ext = this.byExternalId(sig.externalTransactionId);
    if (ext) return ext;
    let best: Transaction | undefined;
    let bs = 0;
    for (const t of this.txs.values()) {
      if (t.refundOf || t.deletedAt || !statuses.includes(t.pendingStatus ?? t.paymentStatus)) continue;
      if (sig.maskedCard && t.maskedCardIdentifier && sig.maskedCard !== t.maskedCardIdentifier) continue;
      if (sig.currency !== t.originalCurrency) continue;
      const sc = duplicateScore({ ...sig, source: sig.source === 'statement' ? 'statement' : 'email' }, t);
      if (sc > bs) {
        bs = sc;
        best = t;
      }
    }
    return bs >= REVIEW_THRESHOLD ? best : undefined;
  }

  /**
   * 정규화된 신호 1건 처리. 결과로 생성/병합/갱신/검토 필요 등을 돌려준다.
   */
  /** 서버에서 여러 멤버의 신호를 한 원장으로 받을 때 현재 처리 중인 사용자. */
  private actingUserId: string | null = null;

  /**
   * 정규화된 신호 1건 처리. opts.userId로 신호를 올린 멤버를 지정한다 (서버용, 기본은 원장 사용자).
   */
  ingest(input: PaymentSignal, opts: { userId?: string } = {}): IngestResult {
    this.actingUserId = opts.userId ?? null;
    try {
      return this.ingestInner(input);
    } finally {
      this.actingUserId = null;
    }
  }

  private ingestInner(input: PaymentSignal): IngestResult {
    const sig = this.redactor.redactSignal(input);
    if (!this.privacy.consents[sig.source]) return { action: 'ignored_no_consent', reason: `${sig.source} 수집 권한 꺼짐` };
    if (!Number.isInteger(sig.amount) || sig.amount < 0) return { action: 'rejected', reason: '금액은 0 이상의 최소 단위 정수여야 합니다' };

    const fp = signalFingerprint(sig);
    if (sig.source !== 'manual' && this.seen.has(fp)) return { action: 'dropped_duplicate_signal' };
    this.seen.add(fp);
    const stored: StoredSignal = {
      id: `sg${this.signals.length + 1}`,
      source: sig.source,
      kind: sig.kind,
      receivedAt: this.now(),
      fingerprint: fp,
      rawRef: sig.rawRef ?? null,
      transactionId: null,
      userId: this.actingUserId ?? this.userId,
    };
    this.signals.push(stored);
    const r = this.process(sig, stored.id);
    stored.transactionId = r.transaction?.transactionId ?? null;
    if (r.transaction || r.created) this.emit('budget.changed');
    return r;
  }

  private process(sig: PaymentSignal, sid: string): IngestResult {
    switch (sig.kind) {
      case 'capture':
        return this.applyCapture(sig, sid);
      case 'cancel':
        return this.applyCancel(sig, sid);
      case 'refund':
        return this.applyRefund(sig, sid);
      case 'release':
        return this.applyRelease(sig, sid);
      case 'exchange':
      case 'withdraw':
        return this.applyCashIn(sig, sid);
      case 'topup':
        return this.applyTopup(sig, sid);
      case 'cash_spend':
      case 'transit_spend':
        return this.applyWalletSpend(sig, sid);
      default:
        return this.applyPurchase(sig, sid);
    }
  }

  private applyPurchase(sig: PaymentSignal, sid: string): IngestResult {
    const ext = this.byExternalId(sig.externalTransactionId);
    if (ext) {
      this.mergeInto(ext, sig, sid, 1);
      return { action: 'merged', transaction: ext, score: 1 };
    }
    let best: Transaction | undefined;
    let bs = 0;
    const manual = sig.source === 'manual';
    for (const t of this.txs.values()) {
      // 사용자가 직접 넣은 거래끼리는 중복으로 보지 않는다 (같은 노점에서 두 번 산 경우 등).
      if (manual && t.paymentSources.every((s) => s === 'manual')) continue;
      const sc = duplicateScore(sig, t);
      if (sc > bs) {
        bs = sc;
        best = t;
      }
    }
    // 수동 입력은 자동 병합하지 않고 '중복 의심'으로 확인을 요청한다.
    if (best && bs >= AUTO_MERGE_THRESHOLD && !manual) {
      this.mergeInto(best, sig, sid, bs);
      return { action: 'merged', transaction: best, score: bs };
    }

    const kind = sig.kind;
    const type: TransactionType = kind === 'preauth' ? 'pre_authorization' : kind === 'deposit' ? 'deposit' : 'purchase';
    const status: PaymentStatus = kind === 'auth' || kind === 'preauth' || kind === 'deposit' ? 'authorized' : 'captured';
    const parse = sig.parseConfidence ?? (sig.source === 'manual' || sig.source === 'in_app' ? 1 : 0.95);
    const conf = Math.round(parse * travelRelevance(this.trip, sig) * 100) / 100;
    const t = this.createTx(sig, sid, { paymentStatus: status, transactionType: type, detectionConfidence: conf });
    // 앱 내 결제·영수증·수동 등 '확정된 결제'는 예상 금액이 곧 확정 금액이다.
    if (status === 'captured' && sig.source !== 'notification' && sig.source !== 'sms') t.confirmedBaseAmount = sig.confirmedBaseAmount ?? t.estimatedBaseAmount;

    if (best && bs >= REVIEW_THRESHOLD) {
      this.toReview(t, `중복 의심 (${best.merchantName}, 점수 ${bs})`);
      t.suspectedDuplicateOf = best.transactionId;
    } else if (conf < LOW_CONFIDENCE_THRESHOLD) {
      this.toReview(t, sig.recurring ? '여행과 무관한 정기 결제로 보임' : `인식 신뢰도 낮음 (${conf})`);
    }
    this.linkBookings(t);
    this.applyDeferred(t);
    return { action: t.paymentStatus === 'needs_review' ? 'needs_review' : 'created', transaction: t, score: bs || undefined };
  }

  private toReview(t: Transaction, reason: string): void {
    t.pendingStatus = t.paymentStatus;
    t.paymentStatus = 'needs_review';
    t.reviewReason = reason;
  }

  /** 예약·일정 연결: 결제 예정 금액 해제, 일정 결제 완료 표시 (중복 방지). */
  private linkBookings(t: Transaction): void {
    if (t.paymentStatus === 'needs_review' || HOLD_TYPES.includes(t.transactionType)) return;
    const v = t.confirmedBaseAmount ?? t.estimatedBaseAmount;
    if (t.linkedBookingId) {
      for (const sp of this.scheduledPayments) {
        if (sp.linkedBookingId !== t.linkedBookingId) continue;
        sp.paidAmount = Math.min(sp.amount, sp.paidAmount + v);
      }
    }
    const itin = t.linkedItineraryId ?? this.scheduledPayments.find((p) => p.linkedBookingId && p.linkedBookingId === t.linkedBookingId)?.linkedItineraryId;
    if (itin) {
      const it = this.itinerary.find((i) => i.id === itin);
      if (it) it.isPaid = true;
    }
  }

  private mergeInto(t: Transaction, sig: PaymentSignal, sid: string, score: number): void {
    const cur = Math.max(...t.paymentSources.map((s) => SOURCE_PRIORITY[s]));
    if (!t.paymentSources.includes(sig.source)) t.paymentSources.push(sig.source);
    t.signalIds.push(sid);
    if (sig.source === 'receipt') {
      t.lineItems = sig.lineItems ?? t.lineItems;
      t.receiptId = sid;
      if (sig.merchantLocation) t.merchantLocation = sig.merchantLocation;
    } else if (SOURCE_PRIORITY[sig.source] > cur) {
      t.merchantName = sig.merchantName || t.merchantName;
      if (sig.merchantLocation) t.merchantLocation = sig.merchantLocation;
    }
    if (!t.externalTransactionId && sig.externalTransactionId) t.externalTransactionId = sig.externalTransactionId;
    if (!t.maskedCardIdentifier && sig.maskedCard) t.maskedCardIdentifier = sig.maskedCard;
    if (!t.linkedBookingId && sig.linkedBookingId) {
      t.linkedBookingId = sig.linkedBookingId;
      this.linkBookings(t);
    }
    if (!t.linkedItineraryId && sig.linkedItineraryId) {
      t.linkedItineraryId = sig.linkedItineraryId;
      this.linkBookings(t);
    }
    this.revise(t, 'system', `신호 병합: ${sig.source} (점수 ${score})`);
  }

  private applyDeferred(t: Transaction): void {
    const idx = this.deferred.findIndex((d) => d.externalTransactionId && d.externalTransactionId === t.externalTransactionId);
    if (idx < 0) return;
    const [d] = this.deferred.splice(idx, 1);
    this.process(d, 'deferred');
  }

  private applyCapture(sig: PaymentSignal, sid: string): IngestResult {
    const t = this.findTarget(sig, ['authorized', 'captured']);
    if (!t) {
      // 승인 내역 없이 명세서에만 있는 결제 → 확정 거래로 새로 등록 (카드 명세서 불러오기).
      if (!sig.merchantName || !sig.amount) return { action: 'no_match' };
      return this.applyPurchase({ ...sig, kind: 'purchase' }, sid);
    }
    if (sig.amount && sig.amount !== t.originalAmount && sig.currency === t.originalCurrency) t.originalAmount = sig.amount;
    if (sig.exchangeRate) t.exchangeRate = sig.exchangeRate;
    const conv = this.toBase(t.originalAmount, t.originalCurrency, t.exchangeRate, t.maskedCardIdentifier, t.paymentMethod);
    t.confirmedBaseAmount = sig.confirmedBaseAmount ?? conv.total;
    t.transactionFee = sig.confirmedBaseAmount != null ? t.confirmedBaseAmount - convertToBase(t.originalAmount, t.originalCurrency, this.trip.baseCurrency, t.exchangeRate, 0) : conv.fee;
    t.fxDifference = t.confirmedBaseAmount - t.estimatedBaseAmount;
    // 임시 승인·보증금이 매입되면 그때 지출에 들어간다.
    if (HOLD_TYPES.includes(t.transactionType)) t.transactionType = 'purchase';
    if (t.paymentStatus === 'needs_review') t.pendingStatus = 'captured';
    else if (t.paymentStatus === 'authorized') t.paymentStatus = 'captured';
    if (!t.paymentSources.includes(sig.source)) t.paymentSources.push(sig.source);
    t.signalIds.push(sid);
    this.linkBookings(t);
    this.revise(t, 'system', `청구 확정 ${t.confirmedBaseAmount} (차액 ${t.fxDifference})`);
    return { action: 'updated', transaction: t };
  }

  private applyCancel(sig: PaymentSignal, sid: string): IngestResult {
    const t = this.findTarget(sig, ['authorized', 'captured', 'partially_refunded']);
    if (!t) {
      this.deferred.push(sig);
      return { action: 'deferred', reason: '원거래 승인 신호 대기' };
    }
    t.signalIds.push(sid);
    const st = t.paymentStatus === 'needs_review' ? t.pendingStatus! : t.paymentStatus;
    if (st === 'authorized') {
      const to: PaymentStatus = HOLD_TYPES.includes(t.transactionType) ? 'released' : 'voided';
      t.paymentStatus = to;
      t.pendingStatus = null;
      this.revise(t, 'system', to === 'voided' ? '승인 취소 (전체)' : '임시 승인 해제');
      this.releaseBooking(t);
      return { action: to, transaction: t };
    }
    const created = this.addRefund(t, t.originalAmount - t.refundedOriginalAmount, 'cancellation', sig.occurredAt);
    return { action: 'refunded', transaction: t, created: created ?? undefined };
  }

  private applyRelease(sig: PaymentSignal, sid: string): IngestResult {
    const t = this.findTarget(sig, ['authorized']);
    if (!t || !HOLD_TYPES.includes(t.transactionType)) return { action: 'no_match' };
    t.signalIds.push(sid);
    t.paymentStatus = 'released';
    this.revise(t, 'system', '임시 승인·보증금 해제');
    return { action: 'released', transaction: t };
  }

  private applyRefund(sig: PaymentSignal, sid: string): IngestResult {
    const t = this.findTarget(sig, ['captured', 'partially_refunded', 'authorized']);
    if (!t) return { action: 'no_match' };
    t.signalIds.push(sid);
    const created = this.addRefund(t, sig.amount, 'partial_refund', sig.occurredAt);
    return { action: created ? 'refunded' : 'no_match', transaction: t, created: created ?? undefined };
  }

  /** 예약이 취소되면 결제 예정 금액을 되살린다. */
  private releaseBooking(t: Transaction): void {
    if (!t.linkedBookingId) return;
    for (const sp of this.scheduledPayments) if (sp.linkedBookingId === t.linkedBookingId) sp.paidAmount = 0;
  }

  /**
   * 환불은 별도 거래로 만들고 원거래에 연결한다. 누적 환불액은 원거래 금액을 넘지 않는다.
   * 기준통화 환불액은 원거래 유효 금액의 비율로 잡고, 환불일 환율과의 차이는 fxDifference로 표시한다.
   * 이후 명세서가 환불 확정 금액을 주면 확정 금액이 우선한다.
   */
  private addRefund(t: Transaction, amount: number, type: 'partial_refund' | 'cancellation', at?: string, actorId?: string): Transaction | null {
    if (t.paymentStatus === 'authorized' && type === 'partial_refund') {
      // 승인 상태에서 부분 취소: 승인 금액을 줄인다.
      const amt = Math.min(amount, t.originalAmount);
      t.originalAmount -= amt;
      const conv = this.toBase(t.originalAmount, t.originalCurrency, t.exchangeRate, t.maskedCardIdentifier, t.paymentMethod);
      t.estimatedBaseAmount = conv.total;
      t.transactionFee = conv.fee;
      if (t.originalAmount === 0) t.paymentStatus = 'voided';
      this.revise(t, actorId ? 'user' : 'system', `승인 금액 부분 취소 ${amt}`, actorId);
      return null;
    }
    const remain = t.originalAmount - t.refundedOriginalAmount;
    const amt = Math.min(amount, remain);
    if (amt <= 0) return null;
    const baseOf = t.override.baseAmount ?? t.confirmedBaseAmount ?? t.estimatedBaseAmount;
    const base = amt === remain ? baseOf - t.refundedBaseAmount : Math.round((baseOf * amt) / t.originalAmount);
    t.refundedOriginalAmount += amt;
    t.refundedBaseAmount += base;
    const when = at ?? this.now();
    const atToday = t.originalCurrency === this.trip.baseCurrency ? base : this.toBase(amt, t.originalCurrency, this.rateFor({ currency: t.originalCurrency, occurredAt: when }), t.maskedCardIdentifier, t.paymentMethod).total;
    const fullCancel = amt === t.originalAmount;
    const r = this.createTx(
      {
        source: t.paymentSource,
        kind: 'refund',
        merchantName: t.merchantName,
        occurredAt: t.transactionDate,
        currency: t.originalCurrency,
        amount: amt,
        maskedCard: t.maskedCardIdentifier ?? undefined,
      },
      null,
      {
        transactionType: fullCancel ? 'cancellation' : type,
        refundOf: t.transactionId,
        exchangeRate: t.exchangeRate,
        estimatedBaseAmount: -base,
        confirmedBaseAmount: -base,
        transactionFee: 0,
        originalAmount: -amt,
        expenseCategory: this.categoryOf(t),
        sharedExpenseFlag: this.isShared(t),
        payerId: t.payerId,
        userId: t.userId,
        budgetInclusionFlag: true,
        paymentMethod: t.paymentMethod,
        fxDifference: atToday - base,
        paymentStatus: 'captured',
      },
    );
    TransactionStateMachine.assert(t.paymentStatus === 'needs_review' ? t.pendingStatus! : t.paymentStatus, t.refundedOriginalAmount >= t.originalAmount ? 'refunded' : 'partially_refunded');
    t.paymentStatus = t.refundedOriginalAmount >= t.originalAmount ? 'refunded' : 'partially_refunded';
    this.revise(t, actorId ? 'user' : 'system', `${fullCancel ? '전체 취소' : '부분 환불'} ${amt} ${t.originalCurrency}`, actorId);
    if (t.paymentStatus === 'refunded') this.releaseBooking(t);
    return r;
  }

  private cashWallet(currency: string, id?: string): Wallet {
    return this.wallets.ensure('cash', currency, id);
  }

  private applyCashIn(sig: PaymentSignal, sid: string): IngestResult {
    const isEx = sig.kind === 'exchange';
    const method = isEx ? 'cash' : 'card';
    const rate = this.rateFor(sig);
    const cost = sig.baseAmountPaid ?? convertToBase(sig.amount, sig.currency, this.trip.baseCurrency, rate, 0);
    const w = this.cashWallet(sig.currency, sig.walletId);
    this.wallets.deposit(w, sig.amount, cost);
    const t = this.createTx(sig, sid, {
      transactionType: isEx ? 'currency_exchange' : 'cash_withdrawal',
      budgetInclusionFlag: false,
      estimatedBaseAmount: cost,
      confirmedBaseAmount: cost,
      transactionFee: 0,
      exchangeRate: sig.amount ? cost / sig.amount : rate,
      paymentMethod: method,
      expenseCategory: '자산 이동',
    });
    let fee: Transaction | undefined;
    if (sig.feeBaseAmount) {
      fee = this.createTx(
        { ...sig, kind: 'purchase', merchantName: `${sig.merchantName} 수수료`, amount: sig.feeBaseAmount, currency: this.trip.baseCurrency },
        null,
        { transactionType: 'fee', expenseCategory: '수수료', confirmedBaseAmount: sig.feeBaseAmount, exchangeRate: 1, transactionFee: sig.feeBaseAmount },
      );
    }
    return { action: 'asset_movement', transaction: t, created: fee };
  }

  private applyTopup(sig: PaymentSignal, sid: string): IngestResult {
    let cost: number;
    let method: 'cash' | 'card' = 'card';
    if (sig.fundedBy === 'cash') {
      method = 'cash';
      try {
        cost = this.wallets.withdraw(this.cashWallet(sig.currency), sig.amount);
      } catch (e) {
        if (e instanceof InsufficientBalanceError) return { action: 'insufficient_balance', reason: e.message };
        throw e;
      }
    } else {
      cost = sig.baseAmountPaid ?? this.toBase(sig.amount, sig.currency, this.rateFor(sig), sig.maskedCard ?? null, 'card').total;
    }
    const w = this.wallets.ensure('transit_card', sig.currency, sig.walletId);
    this.wallets.deposit(w, sig.amount, cost);
    const t = this.createTx(sig, sid, {
      transactionType: 'transit_topup',
      budgetInclusionFlag: false,
      estimatedBaseAmount: cost,
      confirmedBaseAmount: cost,
      transactionFee: 0,
      paymentMethod: method,
      expenseCategory: '자산 이동',
    });
    return { action: 'asset_movement', transaction: t };
  }

  private applyWalletSpend(sig: PaymentSignal, sid: string): IngestResult {
    const isCash = sig.kind === 'cash_spend';
    const w = isCash ? this.cashWallet(sig.currency, sig.walletId) : this.wallets.ensure('transit_card', sig.currency, sig.walletId);
    let cost: number;
    try {
      cost = this.wallets.withdraw(w, sig.amount);
    } catch (e) {
      if (e instanceof InsufficientBalanceError) return { action: 'insufficient_balance', reason: `${e.message} — 실제 잔액 맞추기가 필요합니다` };
      throw e;
    }
    const t = this.createTx(sig, sid, {
      paymentMethod: isCash ? 'cash' : 'transit_card',
      estimatedBaseAmount: cost,
      confirmedBaseAmount: cost,
      transactionFee: 0,
      exchangeRate: sig.amount ? cost / sig.amount : 0,
      expenseCategory: isCash ? (sig.category ?? classifyCategory(sig.merchantName, this.categoryRules)) : '교통',
    });
    return { action: 'created', transaction: t };
  }

  /** 실제 잔액 맞추기 (차이는 '미분류 현금 지출'). */
  adjustWallet(walletId: string, actualBalance: number): Transaction | null {
    const w = this.wallets.wallets.get(walletId);
    if (!w) throw new NotFoundError(`지갑 없음: ${walletId}`);
    const { diff, baseCost } = this.wallets.adjust(w, actualBalance);
    if (diff >= 0) return null;
    return this.createTx(
      { source: 'manual', kind: 'purchase', merchantName: '미분류 현금 지출', occurredAt: this.now(), currency: w.currency, amount: -diff },
      null,
      { paymentMethod: w.kind === 'cash' ? 'cash' : 'transit_card', estimatedBaseAmount: baseCost, confirmedBaseAmount: baseCost, transactionFee: 0, expenseCategory: '기타' },
    );
  }

  // ───────────────────────── 사용자 조작 ─────────────────────────

  private checkVersion(t: Transaction, expected?: number): void {
    if (expected != null && expected !== t.version) throw new VersionConflictError(t.transactionId, expected, t.version);
  }

  /** 수동 지출 추가 (payment_source=manual). */
  addManual(input: Omit<PaymentSignal, 'source' | 'kind'> & { kind?: PaymentSignal['kind'] }, opts: { userId?: string } = {}): IngestResult {
    return this.ingest({ ...input, kind: input.kind ?? 'purchase', source: 'manual' } as PaymentSignal, opts);
  }

  /** 사용자 수정: 원본 필드는 그대로 두고 override에만 기록. 자동 확정이 덮어쓰지 않는다. */
  edit(id: string, patch: UserOverride, opts: { expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    for (const [k, v] of Object.entries(patch) as Array<[keyof UserOverride, unknown]>) {
      if (v === undefined) continue;
      (t.override as Record<string, unknown>)[k] = v;
    }
    t.userModifiedFlag = true;
    this.revise(t, 'user', '사용자 수정', opts.actorId);
    this.emit('budget.changed');
    return t;
  }

  setSplits(id: string, splits: ShareSplit[] | null, opts: { expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    t.splits = splits;
    t.sharedExpenseFlag = true;
    t.userModifiedFlag = true;
    this.revise(t, 'user', '공동 경비 분담 설정', opts.actorId);
    return t;
  }

  delete(id: string, opts: { expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    t.deletedAt = this.now();
    this.revise(t, 'user', '삭제 (복원 가능)', opts.actorId);
    this.emit('budget.changed');
    return t;
  }

  restore(id: string, opts: { expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    t.deletedAt = null;
    this.revise(t, 'user', '복원', opts.actorId);
    this.emit('budget.changed');
    return t;
  }

  /** 원본 값(override 없음) 또는 특정 version의 사용자 수정값으로 되돌린다. */
  revert(id: string, opts: { toVersion?: number; expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    if (opts.toVersion != null) {
      const r = t.revisions.find((x) => x.version === opts.toVersion);
      if (!r) throw new NotFoundError(`버전 없음: ${opts.toVersion}`);
      t.override = { ...r.snapshot.override };
      t.userModifiedFlag = Object.keys(t.override).length > 0;
    } else {
      t.override = {};
      t.userModifiedFlag = false;
    }
    this.revise(t, 'user', opts.toVersion != null ? `v${opts.toVersion} 값으로 되돌림` : '원본 값으로 되돌림', opts.actorId);
    this.emit('budget.changed');
    return t;
  }

  /** '확인 필요' 거래를 여행 지출로 포함. */
  confirm(id: string, opts: { expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    if (t.paymentStatus !== 'needs_review' && t.paymentStatus !== 'excluded') return t;
    t.paymentStatus = t.pendingStatus ?? 'captured';
    t.pendingStatus = null;
    t.detectionConfidence = 1;
    t.reviewReason = null;
    this.linkBookings(t);
    this.revise(t, 'user', '여행 지출로 확인', opts.actorId);
    this.emit('budget.changed');
    return t;
  }

  /** 여행 무관으로 제외. */
  exclude(id: string, opts: { expectedVersion?: number; actorId?: string } = {}): Transaction {
    const t = this.get(id);
    this.checkVersion(t, opts.expectedVersion);
    if (t.paymentStatus !== 'needs_review') t.pendingStatus = t.paymentStatus;
    t.paymentStatus = 'excluded';
    this.revise(t, 'user', '여행 무관으로 제외', opts.actorId);
    this.emit('budget.changed');
    return t;
  }

  /** 사용자가 직접 두 거래를 중복으로 병합: duplicate는 삭제 처리되고 출처는 keep에 합쳐진다. */
  mergeManually(keepId: string, duplicateId: string, actorId?: string): Transaction {
    const keep = this.get(keepId);
    const dup = this.get(duplicateId);
    for (const s of dup.paymentSources) if (!keep.paymentSources.includes(s)) keep.paymentSources.push(s);
    keep.signalIds.push(...dup.signalIds);
    keep.lineItems ??= dup.lineItems;
    keep.receiptId ??= dup.receiptId;
    dup.deletedAt = this.now();
    dup.suspectedDuplicateOf = keep.transactionId;
    this.revise(dup, 'user', `${keep.transactionId}에 병합됨`, actorId);
    this.revise(keep, 'user', `${dup.transactionId} 병합`, actorId);
    this.emit('budget.changed');
    return keep;
  }

  /**
   * 잘못 합쳐진 결제를 나눌 수 있는 조각: 자동으로 합쳐진 결제 신호, 또는 사용자가 합친 거래.
   * 처음 거래를 만든 신호와 청구 확정·취소·환불 신호는 나누지 않는다.
   */
  mergedParts(id: string): Array<{ signalId: string; source: PaymentSource; receivedAt: string; mergedTransactionId: string | null }> {
    const t = this.get(id);
    const out: Array<{ signalId: string; source: PaymentSource; receivedAt: string; mergedTransactionId: string | null }> = [];
    const manual = new Map<string, string>();
    for (const d of this.txs.values()) if (d.deletedAt && d.suspectedDuplicateOf === t.transactionId) for (const sid of d.signalIds) manual.set(sid, d.transactionId);
    t.signalIds.forEach((sid, i) => {
      const sg = this.signals.find((x) => x.id === sid);
      if (!sg) return;
      const dupTx = manual.get(sid);
      if (dupTx) {
        if (!out.some((o) => o.mergedTransactionId === dupTx)) out.push({ signalId: sid, source: sg.source, receivedAt: sg.receivedAt, mergedTransactionId: dupTx });
        return;
      }
      if (i === 0 || !SPLITTABLE_KINDS.has(sg.kind)) return;
      out.push({ signalId: sid, source: sg.source, receivedAt: sg.receivedAt, mergedTransactionId: null });
    });
    return out;
  }

  /**
   * 잘못 합쳐진 결제 나누기 (같은 금액을 두 번 낸 경우 등).
   * - 사용자가 합친 거래: 지웠던 거래를 되살린다.
   * - 자동으로 합쳐진 신호: 그 신호로 같은 금액·날짜·가맹점의 새 거래를 만든다 (원문은 저장하지 않으므로 합쳐진 거래 값을 쓴다).
   * 반환: 떼어 낸 거래.
   */
  splitMerged(id: string, signalId: string, opts: { actorId?: string } = {}): Transaction {
    const t = this.get(id);
    const part = this.mergedParts(id).find((p) => p.signalId === signalId);
    if (!part) throw new Error('나눌 수 있는 결제가 아닙니다');
    let out: Transaction;
    if (part.mergedTransactionId) {
      out = this.get(part.mergedTransactionId);
      const moved = new Set(out.signalIds);
      t.signalIds = t.signalIds.filter((x) => !moved.has(x));
      out.deletedAt = null;
      out.suspectedDuplicateOf = null;
      if (t.receiptId && moved.has(t.receiptId)) [t.receiptId, t.lineItems] = [null, null];
      this.revise(out, 'user', `${t.transactionId}에서 다시 나눔`, opts.actorId);
    } else {
      const now = this.now();
      out = {
        ...structuredClone(t),
        transactionId: this.nextId(),
        paymentSource: part.source,
        paymentSources: [part.source],
        externalTransactionId: null,
        signalIds: [signalId],
        receiptId: t.receiptId === signalId ? signalId : null,
        lineItems: t.receiptId === signalId ? t.lineItems : null,
        originalDataReference: signalId,
        createdAt: now,
        updatedAt: now,
        version: 0,
        revisions: [],
        refundOf: null,
        refundedOriginalAmount: 0,
        refundedBaseAmount: 0,
        suspectedDuplicateOf: null,
        userModifiedFlag: true,
      };
      if (out.paymentStatus === 'needs_review') [out.paymentStatus, out.pendingStatus, out.reviewReason] = [t.pendingStatus ?? 'captured', null, null];
      // 예약·일정 연결은 원래 거래에만 남긴다 (같은 예약을 두 번 낸 것으로 치지 않게)
      out.linkedBookingId = null;
      out.linkedItineraryId = null;
      this.txs.set(out.transactionId, out);
      t.signalIds = t.signalIds.filter((x) => x !== signalId);
      if (t.receiptId === signalId) [t.receiptId, t.lineItems] = [null, null];
      const sg = this.signals.find((x) => x.id === signalId);
      if (sg) sg.transactionId = out.transactionId;
      this.revise(out, 'user', `${t.transactionId}에서 나눔`, opts.actorId);
      this.emit('transaction.created', out.transactionId);
    }
    // 남은 신호로 출처 다시 계산
    const srcs = [...new Set(t.signalIds.map((x) => this.signals.find((g) => g.id === x)?.source).filter((x): x is PaymentSource => !!x))];
    t.paymentSources = srcs.length ? srcs : [t.paymentSource];
    t.userModifiedFlag = true;
    this.revise(t, 'user', `${out.transactionId}을(를) 따로 나눔`, opts.actorId);
    this.emit('budget.changed');
    return out;
  }

  // 환불은 앱이 신청·처리하지 않는다 (사용자 결정). 사용자는 refundGuide()로 안내받아 해당 사이트에서 직접 신청하고,
  // 실제 환불은 카드사 알림·명세서 신호로 감지되어 applyRefund/applyCancel로만 반영된다.

  // ───────────────────────── 예산·일정 설정 ─────────────────────────

  setBudget(patch: Partial<TripBudget>): void {
    this.budget = { ...this.budget, ...patch, categories: { ...this.budget.categories, ...(patch.categories ?? {}) }, daily: { ...this.budget.daily, ...(patch.daily ?? {}) } };
    this.emit('budget.changed');
  }

  // ───────── 여행·일정 편집 ─────────

  /** 여행 이름·날짜·시간대·방문 통화 바꾸기. 이미 있는 거래는 그대로 두고 날짜 계산만 새 기간으로 한다. */
  updateTrip(patch: Partial<Pick<Trip, 'name' | 'startDate' | 'days' | 'utcOffsetMinutes' | 'localCurrencies' | 'foreignFeeRates' | 'stops'>>): Trip {
    if (patch.days != null && (!Number.isInteger(patch.days) || patch.days < 1)) throw new Error('여행 기간은 1일 이상이어야 합니다');
    Object.assign(this.trip, patch);
    // 기간이 줄면 범위를 벗어난 일정은 마지막 날로, 도시 일정은 다시 배치 (자리 없는 경유지는 빠진다)
    for (const it of this.itinerary) if (it.day >= this.trip.days) it.day = this.trip.days - 1;
    if (this.trip.stops?.length) {
      this.trip.stops = layoutStops(this.trip.stops, this.trip.days);
      this.trip.utcOffsetMinutes = this.trip.stops[0].utcOffsetMinutes;
    }
    this.emit('budget.changed');
    return this.trip;
  }

  addMember(name: string): TripMember {
    const n = name.trim().slice(0, 20);
    if (!n) throw new Error('이름을 입력해 주세요');
    let i = this.trip.members.length;
    let id = `${this.userId}-m${i}`;
    while (this.trip.members.some((m) => m.id === id)) id = `${this.userId}-m${++i}`;
    const m = { id, name: n };
    this.trip.members.push(m);
    this.emit('budget.changed');
    return m;
  }

  renameMember(id: string, name: string): void {
    const m = this.trip.members.find((x) => x.id === id);
    if (!m) throw new NotFoundError(`동행자 없음: ${id}`);
    m.name = name.trim().slice(0, 20) || m.name;
    this.emit('budget.changed');
  }

  /** 결제하거나 나눠 낸 기록이 있는 동행자는 뺄 수 없다 (정산이 틀어지므로). */
  removeMember(id: string): void {
    if (id === this.userId) throw new Error('나는 뺄 수 없어요');
    const used = [...this.txs.values()].some((t) => !t.deletedAt && (t.payerId === id || t.userId === id || t.splits?.some((sp) => sp.memberId === id)));
    if (used) throw new Error('이 동행자가 낸 돈이나 나눠 낸 기록이 있어 뺄 수 없어요');
    this.trip.members = this.trip.members.filter((m) => m.id !== id);
    this.emit('budget.changed');
  }

  addItineraryItem(input: { day: number; title: string; category: string; estimatedCost: number; essential?: boolean; isPaid?: boolean; isUserLocked?: boolean; alternative?: ItineraryItem['alternative']; time?: string; place?: string; transport?: string }): ItineraryItem {
    if (!input.title.trim()) throw new Error('일정 이름을 입력해 주세요');
    if (!Number.isInteger(input.estimatedCost) || input.estimatedCost < 0) throw new Error('예상 비용은 0 이상의 정수여야 합니다');
    checkItineraryTime(input.time);
    // 지운 일정의 번호는 다시 쓰지 않는다: '예약 완료' 표시나 결제 연결이 엉뚱한 새 일정에 붙는다
    const used = this.itinerary.map((x) => Number(/^it(\d+)$/.exec(x.id)?.[1] ?? 0));
    const n = Math.max(this.itinSeq, this.itinerary.length, ...used) + 1;
    this.itinSeq = n;
    const item: ItineraryItem = {
      id: `it${n}`,
      day: Math.max(0, Math.min(this.trip.days - 1, Math.floor(input.day))),
      title: input.title.trim().slice(0, 60),
      category: input.category,
      estimatedCost: input.estimatedCost,
      essential: input.essential,
      isPaid: input.isPaid ?? false,
      isUserLocked: input.isUserLocked ?? false,
      alternative: input.alternative,
      ...itineraryDetail(input),
    };
    this.itinerary.push(item);
    this.emit('budget.changed');
    return item;
  }

  updateItineraryItem(id: string, patch: Partial<Pick<ItineraryItem, 'day' | 'title' | 'category' | 'estimatedCost' | 'essential' | 'isPaid' | 'isUserLocked' | 'alternative' | 'time' | 'place' | 'transport'>>): ItineraryItem {
    const it = this.itinerary.find((x) => x.id === id);
    if (!it) throw new NotFoundError(`일정 없음: ${id}`);
    if (patch.estimatedCost != null && (!Number.isInteger(patch.estimatedCost) || patch.estimatedCost < 0)) throw new Error('예상 비용은 0 이상의 정수여야 합니다');
    checkItineraryTime(patch.time);
    const { time, place, transport, ...rest } = patch;
    Object.assign(it, rest);
    // 시간·장소·이동 수단은 빈 값이면 지운다
    for (const [k, v] of Object.entries({ time, place, transport }) as Array<['time' | 'place' | 'transport', string | undefined]>) {
      if (!(k in patch)) continue;
      const d = itineraryDetail({ [k]: v });
      if (d[k] != null) it[k] = d[k];
      else delete it[k];
    }
    if (patch.day != null) it.day = Math.max(0, Math.min(this.trip.days - 1, Math.floor(patch.day)));
    this.emit('budget.changed');
    return it;
  }

  /** 날짜·시간 순 일정 (시간 없는 일정은 그날 맨 뒤, 같으면 넣은 순서). */
  timeline(): ItineraryItem[] {
    return this.itinerary
      .map((it, i) => ({ it, i }))
      .sort((a, b) => a.it.day - b.it.day || (a.it.time ?? '99:99').localeCompare(b.it.time ?? '99:99') || a.i - b.i)
      .map((x) => x.it);
  }

  removeItineraryItem(id: string): void {
    this.itinSeq = Math.max(this.itinSeq, Number(/^it(\d+)$/.exec(id)?.[1] ?? 0));
    this.itinerary = this.itinerary.filter((x) => x.id !== id);
    for (const t of this.txs.values()) if (t.linkedItineraryId === id) t.linkedItineraryId = null;
    for (const sp of this.scheduledPayments) if (sp.linkedItineraryId === id) sp.linkedItineraryId = null;
    this.emit('budget.changed');
  }

  /** 일정 고치기 전 상태 (확정한 일정을 다시 수정할 때 되돌리기·견주기용). */
  itinerarySnapshot(): ItinerarySnapshot {
    const { name, startDate, days, utcOffsetMinutes, localCurrencies, stops } = this.trip;
    const txLinks: Record<string, string> = {};
    for (const t of this.txs.values()) if (t.linkedItineraryId) txLinks[t.transactionId] = t.linkedItineraryId;
    const scheduledLinks: Record<string, string> = {};
    for (const p of this.scheduledPayments) if (p.linkedItineraryId) scheduledLinks[p.id] = p.linkedItineraryId;
    return structuredCopy({ trip: { name, startDate, days, utcOffsetMinutes, localCurrencies, stops }, items: this.itinerary, txLinks, scheduledLinks });
  }

  /** 담아 둔 일정·여행 날짜로 되돌린다. 결제 기록은 건드리지 않고, 끊어진 일정 연결만 다시 잇는다. */
  restoreItinerary(snap: ItinerarySnapshot): void {
    const s = structuredCopy(snap);
    Object.assign(this.trip, s.trip);
    this.itinerary = s.items;
    const ids = new Set(s.items.map((i) => i.id));
    for (const t of this.txs.values()) {
      const want = s.txLinks[t.transactionId];
      if (want && ids.has(want)) t.linkedItineraryId = want;
      else if (t.linkedItineraryId && !ids.has(t.linkedItineraryId)) t.linkedItineraryId = null;
    }
    for (const p of this.scheduledPayments) {
      const want = s.scheduledLinks[p.id];
      if (want && ids.has(want)) p.linkedItineraryId = want;
      else if (p.linkedItineraryId && !ids.has(p.linkedItineraryId)) p.linkedItineraryId = null;
    }
    this.emit('budget.changed');
  }

  /**
   * 예약 확인 메일에서 읽은 예약을 넣는다. 확정 → 결제, 취소 → 취소, 후불 → 결제 예정 금액.
   * 같은 예약의 결제 예정 금액이 이미 있으면 새로 만들지 않고 금액·날짜만 고친다.
   */
  applyBooking(p: ParsedBookingEmail, opts: { userId?: string; /** 이미 있는 예약 id에 잇기 (예: 결제 예정 금액의 linkedBookingId). */ bookingId?: string } = {}): { kind: 'signal'; result: IngestResult } | { kind: 'scheduled'; scheduled: ScheduledPayment } | { kind: 'none'; reason: string } {
    if (p.ignoredReason) return { kind: 'none', reason: p.ignoredReason };
    const base = this.trip.baseCurrency;
    const { signal, scheduled } = bookingToLedger(p, (a, c) => convertToBase(a, c, base, this.fx.rate(c, base, p.receivedAt)));
    if (opts.bookingId) {
      if (signal) signal.linkedBookingId = opts.bookingId;
      if (scheduled) scheduled.linkedBookingId = opts.bookingId;
    }
    if (signal) return { kind: 'signal', result: this.ingest(signal, { userId: opts.userId }) };
    if (scheduled) {
      const cur = this.scheduledPayments.find((x) => x.id === scheduled.id);
      if (cur) {
        Object.assign(cur, { amount: scheduled.amount, dueDate: scheduled.dueDate, title: scheduled.title });
        this.emit('budget.changed');
        return { kind: 'scheduled', scheduled: cur };
      }
      return { kind: 'scheduled', scheduled: this.addScheduledPayment(scheduled) };
    }
    return { kind: 'none', reason: '금액을 찾지 못했어요' };
  }

  addScheduledPayment(p: Omit<ScheduledPayment, 'paidAmount'> & { paidAmount?: number }): ScheduledPayment {
    const sp = { paidAmount: 0, ...p };
    this.scheduledPayments.push(sp);
    this.emit('budget.changed');
    return sp;
  }

  // ───────────────────────── 보안·개인정보 (8절) ─────────────────────────

  /** 권한 철회: 해당 출처 수집 즉시 중단 + 원문 참조 삭제. 이미 등록된 거래는 유지. */
  revokeConsent(source: PaymentSource): number {
    this.privacy.consents[source] = false;
    return this.purgeRaw(source);
  }

  /** 특정 출처(와 사용자)의 원문 참조 삭제. 서버는 멤버별 권한 철회에 이것을 쓴다. */
  purgeRaw(source: PaymentSource, userId?: string): number {
    let purged = 0;
    for (const s of this.signals) {
      if (s.source === source && s.rawRef !== null && (!userId || s.userId === userId)) {
        s.rawRef = null;
        purged++;
      }
    }
    for (const t of this.txs.values()) if (t.paymentSource === source && (!userId || t.userId === userId)) t.originalDataReference = null;
    this.emit('consent.revoked');
    return purged;
  }

  grantConsent(source: PaymentSource): void {
    this.privacy.consents[source] = true;
  }

  /** 보존 기간이 지난 원문 참조 삭제. */
  applyRetention(): number {
    const cutoff = Date.parse(this.now()) - this.privacy.rawRetentionDays * 864e5;
    let n = 0;
    for (const s of this.signals) {
      if (s.rawRef && Date.parse(s.receivedAt) < cutoff) {
        s.rawRef = null;
        n++;
      }
    }
    return n;
  }

  /** 결제 정보 완전 삭제 (원본 신호·영수증 포함). 예산·일정 설정은 유지. */
  wipePaymentData(userId?: string): void {
    if (userId) {
      // 서버: 한 멤버의 결제 정보만 삭제 (그 멤버가 올린 거래와 원본 신호).
      // 다른 동행자의 정산 기록을 익명으로 남길지는 미결 사항 (설계 문서 11절).
      for (const [id, t] of this.txs) if (t.userId === userId) this.txs.delete(id);
      this.signals = this.signals.filter((sg) => sg.userId !== userId);
      this.emit('data.wiped');
      return;
    }
    this.txs.clear();
    this.signals = [];
    this.seen.clear();
    this.deferred = [];
    this.wallets.clear();
    for (const sp of this.scheduledPayments) sp.paidAmount = 0;
    this.emit('data.wiped');
  }

  consentList(): ConsentSettings {
    const out = {} as ConsentSettings;
    for (const s of PAYMENT_SOURCES) out[s] = this.privacy.consents[s];
    return out;
  }

  // ───────────────────────── 직렬화 (LocalStore / 서버 저장) ─────────────────────────

  /** 동기화용: 외부(서버/다른 기기)에서 받은 거래를 그대로 반영. version이 높을 때만. */
  upsertRemote(t: Transaction): 'applied' | 'stale' {
    const cur = this.txs.get(t.transactionId);
    if (cur && cur.version >= t.version) return 'stale';
    this.txs.set(t.transactionId, structuredClone(t));
    const n = Number(t.transactionId.replace(/\D/g, ''));
    if (t.transactionId.startsWith(this.idPrefix) && n > this.seq) this.seq = n;
    this.emit('transaction.changed', t.transactionId);
    return 'applied';
  }

  snapshot(): { transactions: Transaction[]; wallets: Wallet[]; signals: StoredSignal[]; scheduledPayments: ScheduledPayment[]; itinerary: ItineraryItem[] } {
    return structuredClone({
      transactions: [...this.txs.values()],
      wallets: this.wallets.list(),
      signals: this.signals,
      scheduledPayments: this.scheduledPayments,
      itinerary: this.itinerary,
    });
  }

  // ───────── 영구 저장 (기기 저장소·DB) ─────────

  /**
   * 원장 전체 상태를 JSON으로 내보낸다. 기기 저장소와 서버 DB가 이 형태를 그대로 저장하고,
   * fromState()로 똑같이 되살린다 (중복 판정 지문, 순서 뒤바뀐 취소 신호, id 순번까지 포함).
   */
  exportState(): LedgerState {
    return structuredClone({
      schemaVersion: LEDGER_STATE_VERSION,
      trip: this.trip,
      budget: this.budget,
      userId: this.userId,
      itinerary: this.itinerary,
      itinSeq: this.itinSeq,
      scheduledPayments: this.scheduledPayments,
      privacy: this.privacy,
      categoryRules: this.categoryRules,
      idPrefix: this.idPrefix,
      seq: this.seq,
      eventSeq: this.eventSeq,
      todayOverride: this.todayOverride,
      transactions: [...this.txs.values()],
      signals: this.signals,
      seen: [...this.seen],
      deferred: this.deferred,
      wallets: this.wallets.list(),
    });
  }

  /** exportState()로 저장한 상태에서 원장을 되살린다. 환율 제공자와 시계는 저장하지 않으므로 다시 넘긴다. */
  static fromState(state: LedgerState, opts: { fx: FxRateProvider; now?: () => string }): TripLedger {
    if (state.schemaVersion !== LEDGER_STATE_VERSION) throw new Error(`지원하지 않는 원장 저장 형식: ${state.schemaVersion}`);
    const s = structuredClone(state);
    const l = new TripLedger({
      trip: s.trip,
      budget: s.budget,
      userId: s.userId,
      fx: opts.fx,
      itinerary: s.itinerary,
      scheduledPayments: s.scheduledPayments,
      privacy: s.privacy,
      categoryRules: s.categoryRules,
      now: opts.now,
      idPrefix: s.idPrefix,
    });
    l.privacy = s.privacy;
    l.itinSeq = s.itinSeq ?? 0;
    l.seq = s.seq;
    l.eventSeq = s.eventSeq;
    l.todayOverride = s.todayOverride;
    for (const t of s.transactions) l.txs.set(t.transactionId, t);
    l.signals = s.signals;
    l.seen = new Set(s.seen);
    l.deferred = s.deferred;
    for (const w of s.wallets) l.wallets.wallets.set(w.id, w);
    return l;
  }

  /** 테스트·디버그 편의: 거래가 들어간 순서의 날짜 문자열. */
  localDateOf(t: Transaction): string {
    return localDate(this.trip, this.dateOf(t));
  }
}

const structuredCopy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function checkItineraryTime(t: string | undefined): void {
  if (t == null || t === '') return;
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('시간은 09:30처럼 넣어 주세요');
}

function itineraryDetail(input: { time?: string; place?: string; transport?: string }): Pick<ItineraryItem, 'time' | 'place' | 'transport'> {
  const out: Pick<ItineraryItem, 'time' | 'place' | 'transport'> = {};
  const t = input.time?.trim();
  if (t) {
    const [h, mm] = t.split(':');
    out.time = `${h.padStart(2, '0')}:${mm}`;
  }
  const p = input.place?.trim().slice(0, 60);
  if (p) out.place = p;
  const tr = input.transport?.trim().slice(0, 30);
  if (tr) out.transport = tr;
  return out;
}
