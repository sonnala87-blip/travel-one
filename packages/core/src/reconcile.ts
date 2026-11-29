/** 7.2 중복 판단 점수 계산과 7.1 여행 관련성. 순수 함수라 기기·서버가 같이 쓴다. */

import { merchantSimilarity } from './normalize.js';
import type { PaymentSignal, PaymentSource, Transaction, Trip } from './types.js';

export const AUTO_MERGE_THRESHOLD = 0.85;
export const REVIEW_THRESHOLD = 0.6;
export const LOW_CONFIDENCE_THRESHOLD = 0.7;

/** 필드 병합 우선순위 (클수록 신뢰). 사용자 수정값은 override로 별도 최우선. */
export const SOURCE_PRIORITY: Record<PaymentSource, number> = {
  bank_api: 6,
  statement: 6,
  notification: 5,
  sms: 5,
  in_app: 4,
  email: 3,
  receipt: 2,
  manual: 1,
};

/** 출처 조합별 후보 시간 창 (분). */
export function matchWindowMinutes(a: PaymentSource, b: PaymentSource): number {
  if ([a, b].some((x) => x === 'email' || x === 'statement' || x === 'bank_api')) return 72 * 60;
  if ([a, b].includes('receipt')) return 120;
  if (a === b) return 10;
  return 30;
}

const PURCHASE_LIKE = new Set(['purchase', 'pre_authorization', 'deposit']);

/** 신호와 기존 거래의 중복 점수 (0~1). 0이면 후보가 아님. */
export function duplicateScore(sig: PaymentSignal, t: Transaction): number {
  if (t.refundOf || t.deletedAt || !PURCHASE_LIKE.has(t.transactionType)) return 0;
  if (sig.externalTransactionId && t.externalTransactionId && sig.externalTransactionId !== t.externalTransactionId) return 0;
  if (sig.maskedCard && t.maskedCardIdentifier && sig.maskedCard !== t.maskedCardIdentifier) return 0;
  if (sig.currency !== t.originalCurrency) return 0;
  const dtMin = Math.abs(Date.parse(sig.occurredAt) - Date.parse(t.transactionDate)) / 60000;
  // 가장 관대한 창: 거래에 이미 병합된 출처들과의 조합 중 최대.
  const w = Math.max(...t.paymentSources.map((s) => matchWindowMinutes(sig.source, s)));
  if (!(dtMin <= w)) return 0;

  let sc = 0;
  if (sig.amount === t.originalAmount) sc += 0.35;
  else if ((sig.source === 'receipt' || sig.source === 'email') && Math.abs(sig.amount - t.originalAmount) / t.originalAmount <= 0.03) sc += 0.25;
  const m = merchantSimilarity(sig.merchantName, t.merchantName);
  sc += m >= 0.9 ? 0.25 : m >= 0.75 ? 0.15 : 0;
  sc += 0.2 * (1 - dtMin / w);
  sc += sig.maskedCard && t.maskedCardIdentifier ? 0.15 : 0.07;
  if (!t.paymentSources.includes(sig.source)) sc += 0.05;
  return Math.round(sc * 100) / 100;
}

export function localDayIndex(trip: Trip, iso: string): number {
  const localMs = Date.parse(iso) + trip.utcOffsetMinutes * 60000;
  const start = Date.parse(`${trip.startDate}T00:00:00Z`);
  return Math.floor((localMs - start) / 864e5);
}

export function localDate(trip: Trip, iso: string): string {
  return new Date(Date.parse(iso) + trip.utcOffsetMinutes * 60000).toISOString().slice(0, 10);
}

/** 여행 관련성 0~1 (7.1). */
export function travelRelevance(trip: Trip, sig: PaymentSignal): number {
  if (sig.linkedBookingId || sig.linkedItineraryId) return 1;
  let r = 1;
  if (sig.recurring) r -= 0.4;
  const foreign = trip.localCurrencies.includes(sig.currency);
  if (!foreign && sig.source !== 'manual') r -= 0.3;
  const d = localDayIndex(trip, sig.occurredAt);
  if (d < -30 || d > trip.days + 30) r -= 0.5;
  else if (d < 0 || d >= trip.days) r -= 0.2;
  return Math.max(0, Math.round(r * 100) / 100);
}

export function signalFingerprint(sig: PaymentSignal): string {
  const body =
    sig.rawHash ??
    JSON.stringify([sig.kind, sig.externalTransactionId ?? null, sig.merchantName, sig.amount, sig.currency, sig.occurredAt, sig.maskedCard ?? null]);
  return `${sig.source}|${body}`;
}
