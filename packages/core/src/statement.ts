/**
 * 카드 명세서(이용내역) 파일 읽기.
 *
 * 카드사 홈페이지에서 내려받은 CSV, 엑셀(.xls로 저장된 HTML 표 포함), 또는 엑셀을 읽어 둔 행 배열을 받아
 * 열 이름을 자동으로 찾고 확정 청구(capture)·취소(refund) 신호로 바꾼다.
 * 명세서는 '확정 금액'의 근거라서, 같은 결제의 승인 알림이 있으면 그 거래에 합쳐지고 확정 금액·환율이 반영된다.
 *
 * 열 이름은 카드사마다 다르다. 아래 후보는 흔한 이름을 모은 것이고, 실제 파일에서 못 찾는 열이 있으면 후보에 추가한다.
 */
import { toMinor } from './money.js';
import { maskCard, redactText } from './pii.js';
import type { CurrencyCode, PaymentSignal } from './types.js';

export type StatementColumn = 'date' | 'time' | 'merchant' | 'localAmount' | 'currency' | 'baseAmount' | 'card' | 'approvalNo' | 'status' | 'fee' | 'rate';

/** 열 이름 후보 (앞에 있을수록 우선). 공백·괄호는 무시하고 비교한다. */
const HEADER_CANDIDATES: Record<StatementColumn, RegExp[]> = {
  date: [/^(이용|거래|승인|매출|사용)(일자|일시|일)$/, /^일자$/, /^날짜$/, /^date$/i, /^transactiondate$/i],
  time: [/^(이용|승인|거래)?시간$/, /^time$/i],
  merchant: [/^(이용)?가맹점(명)?$/, /^이용(하신)?곳$/, /^사용처$/, /^이용처$/, /^가맹점정보$/, /^(merchant|description|store)$/i],
  localAmount: [/^(현지|해외|외화)(이용)?금액$/, /^현지통화금액$/, /^이용금액(현지|외화)$/, /^(현지)?원금$/, /^(localamount|foreignamount|amount)$/i],
  currency: [/^(현지)?통화(코드)?$/, /^currency$/i],
  baseAmount: [/^(원화|청구|결제|이용)(환산)?금액(원)?$/, /^원화환산금액$/, /^이용금액(원)?$/, /^결제원금$/, /^금액$/, /^(baseamount|krw|krwamount)$/i],
  card: [/^(이용)?카드(번호)?$/, /^카드명$/, /^card$/i],
  approvalNo: [/^승인번호$/, /^(approvalno|authcode|externalid)$/i],
  status: [/^(구분|상태|취소여부|매출구분|승인구분)$/, /^(status|type)$/i],
  fee: [/^(해외)?(이용)?수수료$/, /^해외서비스수수료$/, /^fee$/i],
  rate: [/^(적용)?환율$/, /^(rate|exchangerate)$/i],
};

const norm = (h: string) => h.replace(/[\s()[\]_\-·/]/g, '').replace(/﻿/g, '');

export interface StatementRowResult {
  /** 파일 기준 줄 번호 (1부터). */
  line: number;
  status: 'ok' | 'skipped' | 'error';
  reason?: string;
  signal?: PaymentSignal;
}

export interface StatementParseResult {
  columns: Partial<Record<StatementColumn, number>>;
  headerLine: number;
  rows: StatementRowResult[];
  signals: PaymentSignal[];
}

export interface StatementOptions {
  baseCurrency: CurrencyCode;
  /** 연도 없는 날짜(12.11)에 쓸 연도. */
  defaultYear?: number;
  /** 시각이 없을 때 쓸 UTC 오프셋 (분). 명세서 날짜는 보통 한국 시각 → 540. */
  utcOffsetMinutes?: number;
}

/** CSV 한 줄 (따옴표 안 쉼표 처리). */
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

/** 엑셀로 저장된 HTML 표(.xls)를 행 배열로. */
function htmlRows(html: string): string[][] {
  const out: string[][] = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map((c) => decodeEntities(c.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
    if (cells.length) out.push(cells);
  }
  return out;
}

/** 파일 내용 → 행 배열. HTML이면 표로, 아니면 CSV/탭 구분으로 읽는다. */
export function statementRows(content: string): string[][] {
  const text = content.replace(/^﻿/, '');
  if (/<table[\s>]/i.test(text)) return htmlRows(text);
  return csvRows(text).map((r) => r.map((c) => c.trim()));
}

function findHeader(rows: string[][]): { line: number; columns: Partial<Record<StatementColumn, number>> } | null {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cols: Partial<Record<StatementColumn, number>> = {};
    rows[i].forEach((h, idx) => {
      const n = norm(h);
      if (!n) return;
      for (const key of Object.keys(HEADER_CANDIDATES) as StatementColumn[]) {
        if (cols[key] != null) continue;
        if (HEADER_CANDIDATES[key].some((re) => re.test(n))) {
          cols[key] = idx;
          break;
        }
      }
    });
    if (cols.date != null && cols.merchant != null && (cols.baseAmount != null || cols.localAmount != null)) return { line: i, columns: cols };
  }
  return null;
}

/** "-3,000", "(3,000)", "₩3,000", "3,000원", "12.50 USD" → { value, negative, currency? } */
function parseAmount(s: string | undefined): { value: number; negative: boolean; currency?: string } | null {
  if (!s) return null;
  const t = s.replace(/\s/g, '');
  const cur = t.match(/[A-Z]{3}/)?.[0];
  const negative = /^-|^\(.*\)$|^△|^▲/.test(t);
  const num = t.replace(/[^\d.]/g, '');
  if (!num || Number.isNaN(Number(num))) return null;
  return { value: Number(num), negative, currency: cur };
}

function parseDate(s: string | undefined, time: string | undefined, opts: StatementOptions): string | null {
  if (!s) return null;
  // 이미 시간대가 붙은 ISO 시각이면 그대로
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s.trim())) return s.trim();
  const off = opts.utcOffsetMinutes ?? 540;
  const sign = off >= 0 ? '+' : '-';
  const zone = `${sign}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`;
  let y: number, mo: number, d: number;
  let m = s.match(/(\d{4})[./-]\s?(\d{1,2})[./-]\s?(\d{1,2})/) ?? s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{2})[./-](\d{1,2})[./-](\d{1,2})/))) [y, mo, d] = [2000 + +m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})$/))) [y, mo, d] = [opts.defaultYear ?? new Date().getFullYear(), +m[1], +m[2]];
  else return null;
  const tm = (time ?? s).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const hh = tm ? +tm[1] : 12;
  const mm = tm ? +tm[2] : 0;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${y}-${p(mo)}-${p(d)}T${p(hh)}:${p(mm)}:00${zone}`;
}

/** 명세서 행 → 확정 청구·취소 신호. */
export function parseStatement(input: string | string[][], opts: StatementOptions): StatementParseResult {
  const rows = typeof input === 'string' ? statementRows(input) : input.map((r) => r.map((c) => String(c ?? '').trim()));
  const header = findHeader(rows);
  if (!header) return { columns: {}, headerLine: 0, rows: [{ line: 1, status: 'error', reason: '이용일·가맹점·금액 열을 찾지 못했어요' }], signals: [] };
  const c = header.columns;
  const results: StatementRowResult[] = [];
  const signals: PaymentSignal[] = [];

  for (let i = header.line + 1; i < rows.length; i++) {
    const r = rows[i];
    const line = i + 1;
    const cell = (k: StatementColumn) => (c[k] != null ? r[c[k]!] : undefined);
    if (!r.some((x) => x)) continue;
    const merchantRaw = cell('merchant') ?? '';
    if (/^(합계|소계|총계|total)/i.test(merchantRaw) || /^(합계|소계|총계|total)/i.test(cell('date') ?? '')) {
      results.push({ line, status: 'skipped', reason: '합계 행' });
      continue;
    }
    const occurredAt = parseDate(cell('date'), cell('time'), opts);
    if (!occurredAt) {
      results.push({ line, status: 'skipped', reason: '날짜 없음' });
      continue;
    }
    const local = parseAmount(cell('localAmount'));
    const base = parseAmount(cell('baseAmount'));
    let currency = (cell('currency')?.toUpperCase().match(/[A-Z]{3}/)?.[0] ?? local?.currency ?? (local ? undefined : opts.baseCurrency)) as CurrencyCode | undefined;
    // 현지 금액 열은 있는데 통화가 비어 있고 원화 금액만 있으면 국내 결제
    if (!currency && local && !local.value && base) currency = opts.baseCurrency;
    const amt = local && local.value && currency && currency !== opts.baseCurrency ? local : base ?? local;
    if (!amt || !amt.value) {
      results.push({ line, status: 'skipped', reason: '금액 없음' });
      continue;
    }
    if (!currency) currency = opts.baseCurrency;
    const status = cell('status') ?? '';
    const cancelled = amt.negative || /취소|환불|cancel|refund/i.test(status);
    const isLocal = currency !== opts.baseCurrency;
    const fee = parseAmount(cell('fee'))?.value;
    const sig: PaymentSignal = {
      source: 'statement',
      kind: cancelled ? 'refund' : 'capture',
      merchantName: redactText(merchantRaw).replace(/\[(NAME|PHONE|EMAIL|CARD)\]/g, '').trim() || '알 수 없는 가맹점',
      occurredAt,
      currency,
      amount: toMinor(amt.value, currency),
      maskedCard: maskCard(cell('card')),
      externalTransactionId: cell('approvalNo') || undefined,
      paymentMethod: 'card',
      parseConfidence: 1,
    };
    if (isLocal && base && base.value) sig.confirmedBaseAmount = toMinor(base.value, opts.baseCurrency) + (fee ? toMinor(fee, opts.baseCurrency) : 0);
    if (!isLocal) sig.confirmedBaseAmount = toMinor(amt.value, opts.baseCurrency);
    results.push({ line, status: 'ok', signal: sig });
    signals.push(sig);
  }
  return { columns: c, headerLine: header.line + 1, rows: results, signals };
}
