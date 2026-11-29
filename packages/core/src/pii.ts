/**
 * PiiRedactor: 서버 전송 직전 항상 실행한다 (보안 정책 8.1, 8.2).
 * 전체 카드번호, CVC, 전화번호, 이메일, 카드 소유자 이름 패턴을 제거한다.
 */

import type { PaymentSignal } from './types.js';

/** 13~19자리 카드번호 (공백·하이픈 허용). */
const CARD_NUMBER = /\b(?:\d[ -]?){12,18}\d\b/g;
const CVC = /\b(?:CVC|CVV|CVV2|보안코드)\s*[:=]?\s*\d{3,4}\b/gi;
const PHONE = /\b(?:\+?82[- ]?)?0?1[016789][- ]?\d{3,4}[- ]?\d{4}\b/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
/** 카드사 알림의 마스킹된 이름 (홍*동, 김**). */
const MASKED_NAME = /[가-힣]\*+[가-힣]?님?/g;
const PASSWORD = /(비밀번호|password|pin)\s*[:=]?\s*\S+/gi;

export function redactText(text: string): string {
  return text
    .replace(CVC, '[CVC]')
    .replace(PASSWORD, '[SECRET]')
    .replace(EMAIL, '[EMAIL]')
    .replace(CARD_NUMBER, (m) => {
      const digits = m.replace(/\D/g, '');
      return `[CARD•${digits.slice(-4)}]`;
    })
    .replace(PHONE, '[PHONE]')
    .replace(MASKED_NAME, '[NAME]');
}

/** 카드 식별자는 끝 4자리만 남긴다. */
export function maskCard(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const digits = String(value).replace(/\D/g, '');
  if (digits.length < 4) return undefined;
  return digits.slice(-4);
}

/** 금지 필드 (어떤 경로로도 받지 않는다). */
export const FORBIDDEN_FIELDS = ['cardNumber', 'fullCardNumber', 'pan', 'cvc', 'cvv', 'cardPassword', 'pin', 'bankLoginId', 'bankPassword'] as const;

export class PiiRedactor {
  /** 신호에서 민감정보를 제거한 사본을 돌려준다. 금지 필드는 버린다. */
  redactSignal<T extends PaymentSignal>(signal: T): T {
    const copy = { ...signal } as unknown as Record<string, unknown>;
    for (const f of FORBIDDEN_FIELDS) delete copy[f];
    copy.merchantName = redactText(String(copy.merchantName ?? ''));
    if (copy.merchantLocation) copy.merchantLocation = redactText(String(copy.merchantLocation));
    if (copy.maskedCard) copy.maskedCard = maskCard(String(copy.maskedCard));
    if (Array.isArray(copy.lineItems)) copy.lineItems = (copy.lineItems as string[]).map(redactText);
    return copy as unknown as T;
  }

  /** 금지 필드가 들어 있는지 검사 (서버 입력 검증용). */
  findForbidden(obj: Record<string, unknown>): string[] {
    const found: string[] = [];
    for (const f of FORBIDDEN_FIELDS) if (f in obj) found.push(f);
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && /\b(?:\d[ -]?){12,18}\d\b/.test(v) && k !== 'rawHash' && k !== 'rawRef') found.push(k);
    }
    return found;
  }
}
