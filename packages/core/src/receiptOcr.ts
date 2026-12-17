/**
 * 영수증 글자(OCR 결과 줄 목록) → 금액·가게 이름·날짜 추측.
 * 기기 안 OCR이 읽은 줄을 받아서, 사용자가 확인·수정할 초안만 만든다 (자동 저장하지 않음).
 */
import type { CurrencyCode } from './types.js';

export interface ReceiptGuess {
  /** 통화 단위 금액 (엔·원은 정수, 달러는 소수 가능). 못 찾으면 null. */
  total: number | null;
  currency: CurrencyCode | null;
  merchant: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  /** 0~1. 합계 줄에서 찾으면 높다. */
  confidence: number;
  /** 메뉴(품목)와 금액. 가게 이름 아래 ~ 합계 줄 위에서 '이름 … 금액' 모양인 줄. */
  items: ReceiptItem[];
}

export interface ReceiptItem {
  name: string;
  /** 그 줄의 금액 (수량×단가가 있으면 맨 오른쪽 = 줄 합계). */
  price: number;
}

const TOTAL_WORDS = /(合\s*計|総\s*合\s*計|お\s*会\s*計|ご\s*請\s*求|お買上|合计|總計|总计|소\s*계|합\s*계|총\s*액|총\s*합계|결제\s*금액|받을\s*금액|청구\s*금액|grand\s*total|total|amount\s*due|balance\s*due)/i;
const SUBTOTAL = /(小\s*計|小计|subtotal|sub\s*total|소\s*계|부가세|消費税|税|tax|vat|お預|預り|お釣|釣銭|change|cash|現金|받은\s*돈|거스름)/i;
const SKIP_MERCHANT = /(領収|receipt|영수증|tel|電話|전화|\d{2,4}[-./]\d{1,2}[-./]\d{1,2}|〒|主|사업자|등록번호|no\.|#|\d{3,}-\d{3,})/i;

function currencyOf(s: string): CurrencyCode | null {
  if (/[¥￥円]|JPY/.test(s)) return 'JPY';
  if (/[₩원]|KRW/.test(s)) return 'KRW';
  if (/€|EUR/.test(s)) return 'EUR';
  if (/£|GBP/.test(s)) return 'GBP';
  if (/฿|THB|บาท/.test(s)) return 'THB';
  if (/HK\$|HKD/.test(s)) return 'HKD';
  if (/S\$|SGD/.test(s)) return 'SGD';
  if (/NT\$|TWD|元/.test(s)) return 'TWD';
  if (/US\$|\$|USD/.test(s)) return 'USD';
  return null;
}

/** 줄에서 가장 오른쪽 금액. "1,234" "¥1,234" "12.50" "1 234". */
function amountIn(s: string): number | null {
  const ms = [...s.replace(/[oO](?=\d)|(?<=\d)[oO]/g, '0').matchAll(/(\d{1,3}(?:[,.\s]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g)].map((m) => m[1]);
  if (!ms.length) return null;
  let t = ms[ms.length - 1];
  // 천 단위 쉼표·공백 제거. 소수점 두 자리면 소수로 본다.
  if (/[.,]\d{3}$/.test(t) || /\s\d{3}$/.test(t)) t = t.replace(/[,.\s]/g, '');
  else t = t.replace(/[,\s]/g, '');
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? v : null;
}

function dateIn(s: string): string | null {
  const m = s.match(/(20\d{2})\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})/);
  if (!m) return null;
  const [y, mo, d] = [m[1], m[2].padStart(2, '0'), m[3].padStart(2, '0')];
  return Number(mo) >= 1 && Number(mo) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? `${y}-${mo}-${d}` : null;
}

export function parseReceiptText(lines: string[], hint?: CurrencyCode): ReceiptGuess {
  const ls = lines.map((l) => l.trim()).filter(Boolean);
  let total: number | null = null;
  let confidence = 0;
  let currency: CurrencyCode | null = null;

  // 1) 합계 줄 (같은 줄이나 바로 다음 줄의 금액). 여러 개면 마지막 '합계'가 보통 최종 금액.
  for (let i = 0; i < ls.length; i++) {
    if (!TOTAL_WORDS.test(ls[i]) || /小\s*計|小计|subtotal|소\s*계/i.test(ls[i])) continue;
    const v = amountIn(ls[i].replace(TOTAL_WORDS, ' ')) ?? (ls[i + 1] && !SUBTOTAL.test(ls[i + 1]) ? amountIn(ls[i + 1]) : null);
    if (v != null) {
      total = v;
      confidence = 0.8;
      currency = currencyOf(ls[i]) ?? (ls[i + 1] ? currencyOf(ls[i + 1]) : null) ?? currency;
    }
  }
  // 2) 없으면 통화 기호가 붙은 가장 큰 금액
  if (total == null) {
    let best = 0;
    for (const l of ls) {
      if (SUBTOTAL.test(l) || dateIn(l)) continue;
      const c = currencyOf(l);
      const v = amountIn(l);
      if (c && v != null && v > best) {
        best = v;
        currency = c;
      }
    }
    if (best > 0) {
      total = best;
      confidence = 0.5;
    }
  }
  if (!currency) for (const l of ls) if ((currency = currencyOf(l))) break;
  currency = currency ?? hint ?? null;
  if (total != null && (currency === 'JPY' || currency === 'KRW')) total = Math.round(total);

  // 가게 이름: 위쪽 다섯 줄 중 숫자·전화·날짜가 아닌 첫 줄
  const merchant = ls.slice(0, 5).find((l) => l.length >= 2 && !SKIP_MERCHANT.test(l) && !TOTAL_WORDS.test(l) && !/^[\d\s,.:\-¥￥$₩円원]+$/.test(l)) ?? null;
  const date = ls.map(dateIn).find(Boolean) ?? null;
  return { total, currency, merchant, date, confidence, items: itemsIn(ls, merchant) };
}

const ITEM_SKIP = /(tel|電話|전화|사업자|등록번호|대표|주소|카드|card|승인|일시|번호|no\.|#|〒|領収|receipt|영수증|품\s*명|단\s*가|수\s*량|금\s*액|qty|price|item|면세|과세|봉사료|할인|discount|포인트|point)/i;

/** 합계 줄 위의 '메뉴 이름 … 금액' 줄들. 이름만 있는 줄 다음 줄에 금액만 있으면 합친다. */
export function itemsIn(lines: string[], merchant?: string | null): ReceiptItem[] {
  const ls = lines.map((l) => l.trim()).filter(Boolean);
  const end = ls.findIndex((l) => TOTAL_WORDS.test(l) || SUBTOTAL.test(l));
  const start = merchant ? Math.max(0, ls.indexOf(merchant) + 1) : 0;
  const body = ls.slice(start, end < 0 ? ls.length : end);
  const out: ReceiptItem[] = [];
  const nameOf = (l: string) =>
    l
      .replace(/[¥￥$₩€£]|円|원/g, ' ')
      .replace(/(\d{1,3}(?:[,.]\d{3})+|\d+)(?:\.\d{1,2})?/g, ' ')
      .replace(/\s[x×*]\s|\s[x×*]$|[@:]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  for (let i = 0; i < body.length; i++) {
    const l = body[i];
    if (ITEM_SKIP.test(l) || dateIn(l) || /\d{2,4}-\d{3,4}-\d{4}/.test(l) || /\d{1,2}:\d{2}/.test(l)) continue;
    const name = nameOf(l);
    if (!/[가-힣ぁ-んァ-ン一-龥a-zA-Z]{1,}/.test(name)) continue;
    let price = amountIn(l);
    // 이름만 있는 줄 + 다음 줄이 숫자뿐이면 합친다
    if (price == null && body[i + 1] && /^[\d\s,.¥￥$₩€£円원x×*@]+$/.test(body[i + 1])) {
      price = amountIn(body[i + 1]);
      i++;
    }
    if (price == null || price < 1) continue;
    out.push({ name: name.slice(0, 40), price });
    if (out.length >= 50) break;
  }
  return out;
}
