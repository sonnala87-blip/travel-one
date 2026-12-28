import { toMajor, minorDigits, type Transaction, type TripLedger } from '@travel-one/core';

const SYMBOL: Record<string, string> = { JPY: '¥', USD: '$', EUR: '€', GBP: '£' };

/** 현지 통화 금액: ¥3,000 / $12.50 / 3,000원 */
export function money(minor: number, currency: string): string {
  const d = minorDigits(currency);
  const v = toMajor(Math.abs(minor), currency).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sign = minor < 0 ? '−' : '';
  if (currency === 'KRW') return `${sign}${v}원`;
  return `${sign}${SYMBOL[currency] ?? currency + ' '}${v}`;
}

export const won = (n: number) => money(Math.round(n), 'KRW');

/** 확정 전 금액은 '약' 접두어 (설계 6절 공통 규칙). */
export function isEstimate(t: Transaction): boolean {
  return t.override.baseAmount == null && t.confirmedBaseAmount == null && t.paymentStatus === 'authorized';
}

export function baseLabel(l: TripLedger, t: Transaction, amount = l.personalAmount(t)): string {
  return `${isEstimate(t) ? '약 ' : ''}${money(amount, l.trip.baseCurrency)}`;
}

export const SOURCE_LABEL: Record<string, string> = {
  notification: '카드 알림',
  sms: '문자',
  in_app: '앱 내 결제',
  email: '이메일',
  receipt: '영수증',
  statement: '명세서',
  bank_api: '금융 연동',
  manual: '직접 입력',
};

export const SOURCE_ICON: Record<string, string> = {
  notification: '🔔',
  sms: '✉️',
  in_app: '📱',
  email: '📧',
  receipt: '🧾',
  statement: '📄',
  bank_api: '🏦',
  manual: '✍️',
};

export const STATUS_LABEL: Record<string, string> = {
  authorized: '승인',
  captured: '확정',
  partially_refunded: '부분 환불',
  refunded: '환불 완료',
  voided: '취소됨',
  released: '해제됨',
  needs_review: '확인 필요',
  excluded: '제외됨',
};

export const TYPE_LABEL: Record<string, string> = {
  currency_exchange: '환전',
  cash_withdrawal: '현금 인출',
  transit_topup: '교통카드 충전',
  partial_refund: '환불',
  cancellation: '취소 환불',
  pre_authorization: '임시 승인',
  deposit: '보증금',
  fee: '수수료',
};

export const METHOD_LABEL: Record<string, string> = { card: '카드', cash: '현금', transit_card: '교통카드', bank_transfer: '계좌이체', other: '기타' };

export function dateLabel(iso: string, offsetMin: number): string {
  const d = new Date(Date.parse(iso) + offsetMin * 60000);
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${days[d.getUTCDay()]})`;
}

export function timeLabel(iso: string, offsetMin: number): string {
  const d = new Date(Date.parse(iso) + offsetMin * 60000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** 1인 요금. 확인하지 못한 요금을 '무료'라고 하지 않는다. */
export const priceText = (cost: number, unknown?: boolean) => (cost ? `${unknown ? '예상 ' : ''}1인 약 ${won(cost)}` : unknown ? '요금 확인 필요' : '무료');
