/**
 * 여행 종료 후 종합 경비 보고서와 내보내기.
 * - CSV: 요구사항 3절 필드 전부 + 개인 예산 반영 금액
 * - Excel: SpreadsheetML 2003 XML (외부 의존성 없이 Excel에서 바로 열림)
 * - PDF: 보고서 HTML을 서버 렌더러가 PDF로 변환 (1단계, 로드맵 참조)
 */

import { BudgetForecastEngine } from './forecast.js';
import type { TripLedger } from './ledger.js';
import type { SettlementResult } from './settlement.js';
import type { Transaction } from './types.js';

export const CSV_COLUMNS = [
  'transaction_id',
  'trip_id',
  'user_id',
  'payment_source',
  'external_transaction_id',
  'merchant_name',
  'merchant_location',
  'transaction_date',
  'original_currency',
  'original_amount',
  'exchange_rate',
  'estimated_base_currency_amount',
  'confirmed_base_currency_amount',
  'transaction_fee',
  'payment_method',
  'masked_card_identifier',
  'expense_category',
  'expense_subcategory',
  'payment_status',
  'transaction_type',
  'linked_itinerary_id',
  'linked_booking_id',
  'receipt_id',
  'shared_expense_flag',
  'budget_inclusion_flag',
  'detection_confidence',
  'user_modified_flag',
  'original_data_reference',
  'created_at',
  'updated_at',
  'counted_base_amount',
] as const;

function row(ledger: TripLedger, t: Transaction): Array<string | number | boolean | null> {
  return [
    t.transactionId,
    t.tripId,
    t.userId,
    t.paymentSources.join('+'),
    t.externalTransactionId,
    ledger.merchantOf(t),
    t.merchantLocation,
    ledger.dateOf(t),
    t.originalCurrency,
    t.originalAmount,
    Number(t.exchangeRate.toFixed(6)),
    t.estimatedBaseAmount,
    t.confirmedBaseAmount,
    t.transactionFee,
    t.paymentMethod,
    t.maskedCardIdentifier ? `****${t.maskedCardIdentifier}` : null,
    ledger.categoryOf(t),
    t.override.subcategory ?? t.expenseSubcategory,
    t.paymentStatus,
    t.transactionType,
    t.linkedItineraryId,
    t.linkedBookingId,
    t.receiptId,
    ledger.isShared(t),
    t.override.budgetInclusion ?? t.budgetInclusionFlag,
    t.detectionConfidence,
    t.userModifiedFlag,
    t.originalDataReference ? 'on-device' : null,
    t.createdAt,
    t.updatedAt,
    ledger.personalAmount(t),
  ];
}

const csvCell = (v: unknown): string => {
  const s = v == null ? '' : String(v);
  // 수식 주입 방지 (=, +, -, @ 로 시작하는 텍스트).
  const safe = /^[=+@]/.test(s) || (/^-/.test(s) && Number.isNaN(Number(s))) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCSV(ledger: TripLedger): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const t of ledger.list()) lines.push(row(ledger, t).map(csvCell).join(','));
  return lines.join('\n') + '\n';
}

const xmlEsc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

export function toExcelXml(ledger: TripLedger): string {
  const cell = (v: unknown) =>
    typeof v === 'number' ? `<Cell><Data ss:Type="Number">${v}</Data></Cell>` : `<Cell><Data ss:Type="String">${xmlEsc(v == null ? '' : String(v))}</Data></Cell>`;
  const rows = [CSV_COLUMNS as readonly unknown[], ...ledger.list().map((t) => row(ledger, t))].map((r) => `<Row>${r.map(cell).join('')}</Row>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Transactions"><Table>
${rows.join('\n')}
</Table></Worksheet>
</Workbook>
`;
}

export interface TripReport {
  tripId: string;
  name: string;
  baseCurrency: string;
  period: { start: string; end: string };
  budget: { total: number; reserve: number };
  actualSpent: number;
  refunded: number;
  remaining: number;
  projectedTotal: number;
  byCategory: Array<{ category: string; spent: number; limit: number | null }>;
  byDay: Array<{ date: string; spent: number; limit: number }>;
  fees: number;
  fxDifference: number;
  transactionCount: number;
  needsReviewCount: number;
  settlement: SettlementResult;
}

export function buildReport(ledger: TripLedger): TripReport {
  const f = new BudgetForecastEngine().run(ledger);
  const s = f.summary;
  const txs = ledger.list();
  const cats = new Set([...Object.keys(ledger.budget.categories), ...Object.keys(s.byCategory)]);
  return {
    tripId: ledger.trip.tripId,
    name: ledger.trip.name,
    baseCurrency: ledger.trip.baseCurrency,
    period: { start: ledger.trip.startDate, end: ledger.dayIso(ledger.trip.days - 1) },
    budget: { total: s.total, reserve: s.reserve },
    actualSpent: s.actualSpent,
    refunded: s.refunded,
    remaining: s.remaining,
    projectedTotal: f.projectedTotal,
    byCategory: [...cats].map((c) => ({ category: c, spent: s.byCategory[c] ?? 0, limit: ledger.budget.categories[c] ?? null })),
    byDay: s.byDay.map((v, d) => ({ date: ledger.dayIso(d), spent: v, limit: ledger.budget.daily[ledger.dayIso(d)] ?? ledger.budget.defaultDaily })),
    fees: txs.filter((t) => ledger.personalAmount(t) > 0).reduce((a, t) => a + t.transactionFee, 0),
    fxDifference: txs.filter((t) => ledger.personalAmount(t) !== 0).reduce((a, t) => a + t.fxDifference, 0),
    transactionCount: txs.length,
    needsReviewCount: s.needsReviewCount,
    settlement: ledger.settlement(),
  };
}

/** 인쇄·PDF 변환용 보고서 HTML. */
export function reportHtml(r: TripReport): string {
  const n = (v: number) => v.toLocaleString('ko-KR');
  const members = Object.keys(r.settlement.net);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${xmlEsc(r.name)} 경비 보고서</title>
<style>body{font-family:system-ui,sans-serif;margin:32px;color:#111}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}td.n{text-align:right}</style></head><body>
<h1>${xmlEsc(r.name)} 종합 경비 보고서</h1>
<p>${r.period.start} ~ ${r.period.end} · 기준 통화 ${r.baseCurrency}</p>
<table><tr><th>전체 예산</th><td class="n">${n(r.budget.total)}</td></tr><tr><th>실제 지출</th><td class="n">${n(r.actualSpent)}</td></tr><tr><th>환불</th><td class="n">${n(r.refunded)}</td></tr><tr><th>잔여 예산</th><td class="n">${n(r.remaining)}</td></tr><tr><th>해외 결제 수수료</th><td class="n">${n(r.fees)}</td></tr><tr><th>환율 차이</th><td class="n">${n(r.fxDifference)}</td></tr></table>
<h2>카테고리별</h2><table><tr><th>카테고리</th><th>지출</th><th>예산</th></tr>${r.byCategory.map((c) => `<tr><td>${xmlEsc(c.category)}</td><td class="n">${n(c.spent)}</td><td class="n">${c.limit == null ? '-' : n(c.limit)}</td></tr>`).join('')}</table>
<h2>일자별</h2><table><tr><th>날짜</th><th>재량 지출</th><th>일 예산</th></tr>${r.byDay.map((d) => `<tr><td>${d.date}</td><td class="n">${n(d.spent)}</td><td class="n">${n(d.limit)}</td></tr>`).join('')}</table>
<h2>공동 경비 정산</h2><table><tr><th>멤버</th><th>결제</th><th>분담</th><th>순액</th></tr>${members.map((m) => `<tr><td>${xmlEsc(m)}</td><td class="n">${n(r.settlement.paid[m])}</td><td class="n">${n(r.settlement.share[m])}</td><td class="n">${n(r.settlement.net[m])}</td></tr>`).join('')}</table>
<ul>${r.settlement.transfers.map((t) => `<li>${xmlEsc(t.from)} → ${xmlEsc(t.to)} ${n(t.amount)}</li>`).join('')}</ul>
</body></html>`;
}
