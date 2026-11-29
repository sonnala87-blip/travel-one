/**
 * SignalParser: 카드사 알림·결제 문자 본문 → 구조화된 PaymentSignal.
 * 기기 안에서 실행하며, 원문은 서버로 보내지 않는다 (rawHash만 보낸다).
 */

import { toMinor } from './money.js';
import { detectKindFromText } from './normalize.js';
import { maskCard, redactText } from './pii.js';
import type { CurrencyCode, PaymentSignal, PaymentSource } from './types.js';

const CURRENCY_WORDS: Array<[RegExp, CurrencyCode]> = [
  [/원|KRW|₩/i, 'KRW'],
  [/엔|JPY|¥|円/i, 'JPY'],
  [/USD|\$|달러/i, 'USD'],
  [/EUR|€|유로/i, 'EUR'],
  [/THB|바트/i, 'THB'],
  [/VND|동/i, 'VND'],
  [/TWD|대만달러/i, 'TWD'],
  [/CNY|위안/i, 'CNY'],
  [/GBP|£|파운드/i, 'GBP'],
];

const CODE_FIRST = /\b(KRW|JPY|USD|EUR|THB|VND|TWD|CNY|GBP|HKD|SGD)\s*([\d,]+(?:\.\d+)?)/i;
const SYMBOL_FIRST = /([¥$€£₩])\s*([\d,]+(?:\.\d+)?)/;
const AMOUNT_THEN_WORD = /([\d,]+(?:\.\d+)?)\s*(원|엔|円|달러|유로|바트|위안|파운드)/;

/** 결정적 해시 (FNV-1a 32bit). 원문 동일성 판별용. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export interface ParseContext {
  source: PaymentSource;
  /** 알림 수신 시각 (본문에 날짜가 없을 때 사용). */
  receivedAt: string;
  /** 본문 시각을 해석할 UTC 오프셋 (분). 카드사 알림은 보통 한국 시각 → 540. */
  textUtcOffsetMinutes?: number;
}

export interface ParsedSignal {
  signal: PaymentSignal | null;
  confidence: number;
  missing: string[];
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function offsetString(min: number): string {
  const sign = min >= 0 ? '+' : '-';
  const a = Math.abs(min);
  return `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export class SignalParser {
  parse(text: string, ctx: ParseContext): ParsedSignal {
    const missing: string[] = [];
    const kind = detectKindFromText(text);

    let currency: CurrencyCode | undefined;
    let amountStr: string | undefined;
    let m = text.match(CODE_FIRST);
    if (m) {
      currency = m[1].toUpperCase();
      amountStr = m[2];
    } else if ((m = text.match(SYMBOL_FIRST))) {
      currency = { '¥': 'JPY', $: 'USD', '€': 'EUR', '£': 'GBP', '₩': 'KRW' }[m[1]];
      amountStr = m[2];
    } else if ((m = text.match(AMOUNT_THEN_WORD))) {
      amountStr = m[1];
      for (const [re, c] of CURRENCY_WORDS) if (re.test(m[2])) {
        currency = c;
        break;
      }
    }
    if (!currency || !amountStr) missing.push('amount');

    const cardMatch = text.match(/(?:카드|card)[^\d]{0,6}(\d{4})\b/i) ?? text.match(/\((\d{4})\)/) ?? text.match(/[*•]{2,}\s?(\d{4})/);
    const maskedCard = maskCard(cardMatch?.[1]);
    if (!maskedCard) missing.push('card');

    const offset = ctx.textUtcOffsetMinutes ?? 540;
    const received = new Date(ctx.receivedAt);
    let occurredAt = ctx.receivedAt;
    let tail = text;
    const dt = text.match(/(\d{1,2})[/.-](\d{1,2})\s+(\d{1,2}):(\d{2})/);
    if (dt) {
      const year = received.getUTCFullYear();
      occurredAt = `${year}-${pad(+dt[1])}-${pad(+dt[2])}T${pad(+dt[3])}:${dt[4]}:00${offsetString(offset)}`;
      tail = text.slice((dt.index ?? 0) + dt[0].length);
    } else {
      missing.push('time');
    }

    // 가맹점: 시각 뒤 텍스트 (누적/잔액 안내 제거).
    let merchant = tail
      .replace(/누적.*$|잔액.*$|한도.*$/s, '')
      .replace(/일시불|할부\s*\d*개월?|승인|취소|환불/g, '')
      .trim();
    if (!merchant || merchant === tail.trim() && !dt) {
      const parts = text.split(/\s+/);
      merchant = parts[parts.length - 1] ?? '';
    }
    merchant = redactText(merchant).replace(/\[NAME\]/g, '').trim();
    if (!merchant) missing.push('merchant');

    const extId = text.match(/(?:승인번호|승인No\.?|Auth)\s*[:#]?\s*([A-Z0-9-]{4,})/i)?.[1];

    if (missing.includes('amount')) return { signal: null, confidence: 0, missing };

    let confidence = 1;
    if (missing.includes('card')) confidence -= 0.1;
    if (missing.includes('time')) confidence -= 0.1;
    if (missing.includes('merchant')) confidence -= 0.35;

    const signal: PaymentSignal = {
      source: ctx.source,
      kind: kind === 'auth' ? 'auth' : kind,
      externalTransactionId: extId,
      merchantName: merchant || '알 수 없는 가맹점',
      occurredAt,
      currency: currency!,
      amount: toMinor(Number(amountStr!.replace(/,/g, '')), currency!),
      maskedCard,
      paymentMethod: 'card',
      parseConfidence: Math.round(confidence * 100) / 100,
      rawHash: fnv1a(text),
    };
    return { signal, confidence: signal.parseConfidence!, missing };
  }
}
