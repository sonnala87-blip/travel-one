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

const CODES = 'KRW|JPY|USD|EUR|THB|VND|TWD|CNY|GBP|HKD|SGD|AUD|CAD|CHF|PHP|MYR|IDR|NZD';
// 금액 뒤에 '/' ':'가 오면 날짜·시각이다 (JPY 12/11 → 12는 금액이 아님)
const NUM = '([\\d,]+(?:\\.\\d+)?)(?![\\d/:])';
const CODE_FIRST = new RegExp(`\\b(${CODES})\\s*${NUM}`, 'i');
const AMOUNT_THEN_CODE = new RegExp(`${NUM}\\s*(${CODES})\\b`, 'i');
const SYMBOL_FIRST = /([¥$€£₩])\s*([\d,]+(?:\.\d+)?)/;
const AMOUNT_THEN_WORD = /([\d,]+(?:\.\d+)?)\s*(원|엔|円|달러|유로|바트|위안|파운드|동|페소|링깃)(?![가-힣])/;

/** 카드사 이름 (알림 제목·본문에서 찾는다). */
const ISSUERS: Array<[RegExp, string]> = [
  [/신한/, '신한카드'],
  [/KB|국민/, 'KB국민카드'],
  [/삼성/, '삼성카드'],
  [/현대/, '현대카드'],
  [/롯데/, '롯데카드'],
  [/하나|트래블로그/, '하나카드'],
  [/우리/, '우리카드'],
  [/BC|비씨|페이북/i, 'BC카드'],
  [/NH|농협/, 'NH농협카드'],
  [/씨티|Citi/i, '씨티카드'],
  [/카카오뱅크/, '카카오뱅크'],
  [/토스/, '토스뱅크'],
];

/** 결제 알림이 아닌 것 (인증번호·광고·청구 안내 등). 이런 알림은 읽자마자 버린다. */
const NOT_PAYMENT = /인증\s*번호|인증\s*코드|OTP|\(광고\)|광고|이벤트|혜택|청구\s*(금액|서|예정)|결제\s*(예정|일|대금)|명세서|출금\s*예정|납부|한도\s*(상향|변경)|로그인|비밀번호/i;
/** 결제 알림에 보통 들어 있는 말. */
const PAYMENT_WORDS = /승인|결제|사용|취소|환불|매입|일시불|할부|체크|신용|ATM|인출|환전|충전/i;

export function detectIssuer(text: string): string | undefined {
  for (const [re, name] of ISSUERS) if (re.test(text)) return name;
  return undefined;
}

/**
 * 결제 알림으로 보이는지 (금액 + 결제 관련 말, 인증번호·광고·청구 안내 제외).
 * 기기의 알림 읽기 모듈이 이 검사를 통과한 알림만 앱에 넘긴다.
 */
export function looksLikePayment(text: string): boolean {
  if (NOT_PAYMENT.test(text)) return false;
  if (!PAYMENT_WORDS.test(text)) return false;
  return CODE_FIRST.test(text) || AMOUNT_THEN_CODE.test(text) || SYMBOL_FIRST.test(text) || AMOUNT_THEN_WORD.test(text);
}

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
  /** 안드로이드 알림 제목 (보통 카드사·앱 이름). */
  title?: string;
}

export interface ParsedSignal {
  signal: PaymentSignal | null;
  confidence: number;
  missing: string[];
  /** 알아낸 카드사 (있으면). */
  issuer?: string;
  /** 결제 알림이 아니라서 버린 경우 그 이유. */
  ignoredReason?: string;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function offsetString(min: number): string {
  const sign = min >= 0 ? '+' : '-';
  const a = Math.abs(min);
  return `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

const NOISE_TOKEN = /^(승인|해외승인|해외|국내|취소|승인취소|결제|사용|일시불|체크|신용|본인|가족|카드|님|누적|잔액|한도|일시|금액|이용|원|-|\||:)$/;

export class SignalParser {
  parse(rawText: string, ctx: ParseContext): ParsedSignal {
    const text = (ctx.title ? `${ctx.title} ${rawText}` : rawText).replace(/\s+/g, ' ').trim();
    const issuer = detectIssuer(text);
    if (NOT_PAYMENT.test(text)) return { signal: null, confidence: 0, missing: ['amount'], issuer, ignoredReason: '결제 알림이 아님' };
    const missing: string[] = [];
    const kind = detectKindFromText(text);

    // 금액: '누적·잔액·한도' 뒤 숫자는 금액이 아니다
    const body = text.replace(/(누적|잔액|한도|가능\s*금액)[^\d]{0,6}[\d,]+(?:\.\d+)?\s*원?/g, ' ');
    let currency: CurrencyCode | undefined;
    let amountStr: string | undefined;
    let amountSpan = '';
    let m: RegExpMatchArray | null;
    if ((m = body.match(CODE_FIRST))) {
      currency = m[1].toUpperCase();
      amountStr = m[2];
      amountSpan = m[0];
    } else if ((m = body.match(AMOUNT_THEN_CODE))) {
      currency = m[2].toUpperCase();
      amountStr = m[1];
      amountSpan = m[0];
    } else if ((m = body.match(SYMBOL_FIRST))) {
      currency = { '¥': 'JPY', $: 'USD', '€': 'EUR', '£': 'GBP', '₩': 'KRW' }[m[1]];
      amountStr = m[2];
      amountSpan = m[0];
    } else if ((m = body.match(AMOUNT_THEN_WORD))) {
      amountStr = m[1];
      amountSpan = m[0];
      for (const [re, c] of CURRENCY_WORDS)
        if (re.test(m[2])) {
          currency = c;
          break;
        }
    }
    if (!currency || !amountStr) missing.push('amount');

    const cardMatch = text.match(/(?:카드|card|체크|신용)[^\d\n]{0,6}(\d{4})(?!\d)/i) ?? text.match(/\((\d{4})\)/) ?? text.match(/[*•]{2,}\s?(\d{4})(?!\d)/) ?? text.match(/\b(\d{4})\s*(?:승인|해외)/);
    const maskedCard = maskCard(cardMatch?.[1]);
    if (!maskedCard) missing.push('card');

    // 시각: 2026/12/11 12:00, 12/11 12:00, 12.11 12:00, 12월11일 12:00
    const offset = ctx.textUtcOffsetMinutes ?? 540;
    const received = new Date(Date.parse(ctx.receivedAt) + offset * 60_000);
    let occurredAt = ctx.receivedAt;
    let dateSpan = '';
    const dt =
      text.match(/(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})\s+(\d{1,2}):(\d{2})/) ??
      text.match(/()(\d{1,2})[/.-](\d{1,2})\s+(\d{1,2}):(\d{2})/) ??
      text.match(/()(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2}):(\d{2})/);
    if (dt) {
      const month = +dt[2];
      let year = dt[1] ? +dt[1] : received.getUTCFullYear();
      // 1월에 받은 12월 결제 알림 → 작년
      if (!dt[1] && month > received.getUTCMonth() + 1 + 1) year -= 1;
      occurredAt = `${year}-${pad(month)}-${pad(+dt[3])}T${pad(+dt[4])}:${dt[5]}:00${offsetString(offset)}`;
      dateSpan = dt[0];
    } else {
      missing.push('time');
    }

    // 가맹점: 금액·시각·카드·카드사·이름(홍*동)·안내 문구를 지우고 남은 말
    let rest = text;
    for (const span of [amountSpan, dateSpan]) if (span) rest = rest.replace(span, ' ');
    rest = rest
      .replace(/\[[^\]]*\]|【[^】]*】/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/(누적|잔액|한도|가능\s*금액).*$/s, ' ')
      .replace(/(승인|사용|결제)\s*(번호|No\.?)\s*[:#]?\s*[A-Z0-9-]+/gi, ' ')
      .replace(/할부\s*\d*\s*개월?|일시불/g, ' ')
      .replace(/[가-힣]\*[가-힣*]*님?/g, ' ')
      .replace(/(?:카드|체크|신용)[^\d\s]{0,4}\d{4}/g, ' ')
      .replace(/[*•]{2,}\s?\d{0,4}/g, ' ')
      .replace(/트래블로그|SOL\s?트래블|트래블\s?체크/gi, ' ')
      .replace(/\b\d{4}\b/g, ' ')
      .replace(/\b\d{1,2}:\d{2}\b/g, ' ');
    if (ctx.title) rest = rest.replace(ctx.title, ' ');
    for (const [re] of ISSUERS) rest = rest.replace(new RegExp(`\\S*${re.source}\\S*카드|${re.source}카드`, re.flags), ' ');
    const tokens = rest.split(/\s+/).filter((w) => w && !NOISE_TOKEN.test(w) && !/^(해외)?(승인|취소|결제|사용)(취소)?$/.test(w));
    let merchant = redactText(tokens.join(' ')).replace(/\[NAME\]|\[PHONE\]|\[EMAIL\]|\[CARD\]/g, '').trim();
    if (!merchant) missing.push('merchant');

    const extId = text.match(/(?:승인\s*번호|승인No\.?|Auth)\s*[:#]?\s*([A-Z0-9-]{4,})/i)?.[1];

    if (missing.includes('amount')) return { signal: null, confidence: 0, missing, issuer };

    let confidence = 1;
    if (missing.includes('card')) confidence -= 0.1;
    if (missing.includes('time')) confidence -= 0.1;
    if (missing.includes('merchant')) confidence -= 0.35;
    if (!PAYMENT_WORDS.test(text)) confidence -= 0.2;
    merchant = merchant.slice(0, 60);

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
      parseConfidence: Math.round(Math.max(0, confidence) * 100) / 100,
      rawHash: fnv1a(text),
    };
    return { signal, confidence: signal.parseConfidence!, missing, issuer };
  }
}
