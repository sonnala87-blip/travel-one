/**
 * 카드 결제 알림 → 엔진. 안드로이드 모듈이 넘긴 알림(또는 사용자가 붙여넣은 문구)을 기기 안에서 분석한다.
 * 알림 원문은 서버로 보내지 않는다.
 */
import { SignalParser, type ParsedSignal } from '@travel-one/core';
import type { PaymentNotification } from '../modules/payment-notifications';

const parser = new SignalParser();

export function parseAlert(text: string, opts: { title?: string; receivedAt?: string; source?: 'notification' | 'sms' } = {}): ParsedSignal {
  return parser.parse(text, { source: opts.source ?? 'notification', receivedAt: opts.receivedAt ?? new Date().toISOString(), title: opts.title });
}

export function parseNativeNotification(n: PaymentNotification): ParsedSignal {
  return parseAlert(n.text, { title: n.title || n.appLabel, receivedAt: new Date(n.postedAt || Date.now()).toISOString() });
}

/** 파일 바이트 → 글자. UTF-8이 아니면 EUC-KR(한국 카드사 CSV에 흔함)로 다시 시도. */
export function decodeBytes(bytes: Uint8Array): { text: string; encoding: string } | null {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    /* fallthrough */
  }
  try {
    return { text: new TextDecoder('euc-kr').decode(bytes), encoding: 'euc-kr' };
  } catch {
    return null;
  }
}
