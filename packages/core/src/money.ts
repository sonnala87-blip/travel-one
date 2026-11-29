import type { CurrencyCode } from './types.js';

/** ISO 4217 소수 자릿수. 목록에 없으면 2자리로 본다. */
const MINOR_DIGITS: Record<string, number> = {
  KRW: 0,
  JPY: 0,
  VND: 0,
  TWD: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CNY: 2,
  HKD: 2,
  THB: 2,
  SGD: 2,
  AUD: 2,
  KWD: 3,
  BHD: 3,
};

export function minorDigits(currency: CurrencyCode): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

/** 표시 금액(예: 12.5 USD)을 최소 단위 정수(1250)로. */
export function toMinor(major: number, currency: CurrencyCode): number {
  return Math.round(major * 10 ** minorDigits(currency));
}

export function toMajor(minor: number, currency: CurrencyCode): number {
  return minor / 10 ** minorDigits(currency);
}

/**
 * 원 통화 최소 단위 → 기준통화 최소 단위.
 * rate는 "1 원통화 = rate 기준통화" (표시 단위 기준), feeRate는 해외 결제 수수료율.
 */
export function convertToBase(
  amountMinor: number,
  currency: CurrencyCode,
  baseCurrency: CurrencyCode,
  rate: number,
  feeRate = 0,
): number {
  if (currency === baseCurrency) return amountMinor;
  const major = toMajor(amountMinor, currency);
  return Math.round(major * rate * (1 + feeRate) * 10 ** minorDigits(baseCurrency));
}

export function formatMoney(minor: number, currency: CurrencyCode): string {
  const digits = minorDigits(currency);
  const v = toMajor(minor, currency);
  const s = v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${currency} ${s}`;
}

/** 환율 제공자 인터페이스 (서버 FxRateService가 구현). */
export interface FxRateProvider {
  /** 1 quote = ? base. at은 기준 시각 (승인 시각). */
  rate(quote: CurrencyCode, base: CurrencyCode, at?: string): number;
}

/** 고정 환율표. 테스트·시뮬레이터·오프라인 캐시에 쓴다. */
export class StaticFxRates implements FxRateProvider {
  constructor(private table: Record<string, number>) {}
  set(quote: CurrencyCode, base: CurrencyCode, rate: number): void {
    this.table[`${quote}/${base}`] = rate;
  }
  rate(quote: CurrencyCode, base: CurrencyCode): number {
    if (quote === base) return 1;
    const r = this.table[`${quote}/${base}`];
    if (r == null) throw new Error(`환율 없음: ${quote}/${base}`);
    return r;
  }
}
