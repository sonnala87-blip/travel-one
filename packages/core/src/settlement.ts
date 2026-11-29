/** 7.8 정산: 멤버별 순액 → 탐욕법 최소 송금. */

import type { ShareSplit } from './types.js';

export interface SharedExpense {
  amount: number; // 기준통화, 환불 반영 후 유효 금액
  payerId: string;
  splits?: ShareSplit[] | null;
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
}

export interface SettlementResult {
  paid: Record<string, number>;
  share: Record<string, number>;
  net: Record<string, number>;
  transfers: SettlementTransfer[];
}

/** 균등 분할. 끝자리 차액은 결제자에게 배정해 합계를 맞춘다. */
export function equalSplit(amount: number, memberIds: string[], payerId: string): ShareSplit[] {
  const n = memberIds.length;
  const each = Math.trunc(amount / n);
  const splits = memberIds.map((memberId) => ({ memberId, amount: each }));
  const rest = amount - each * n;
  const p = splits.find((s) => s.memberId === payerId) ?? splits[0];
  p.amount += rest;
  return splits;
}

/** 비율 분할 (weights 합이 0이면 균등). */
export function ratioSplit(amount: number, weights: Record<string, number>, payerId: string): ShareSplit[] {
  const ids = Object.keys(weights);
  const total = ids.reduce((a, k) => a + weights[k], 0);
  if (!total) return equalSplit(amount, ids, payerId);
  const splits = ids.map((memberId) => ({ memberId, amount: Math.trunc((amount * weights[memberId]) / total) }));
  const rest = amount - splits.reduce((a, s) => a + s.amount, 0);
  (splits.find((s) => s.memberId === payerId) ?? splits[0]).amount += rest;
  return splits;
}

/** splits를 유효 금액(환불 반영)에 맞춰 비례 축소한다. */
export function scaleSplits(splits: ShareSplit[], amount: number, payerId: string): ShareSplit[] {
  const total = splits.reduce((a, s) => a + s.amount, 0);
  if (total === amount) return splits;
  if (!total) return splits.map((s) => ({ ...s, amount: 0 }));
  const w: Record<string, number> = {};
  for (const s of splits) w[s.memberId] = (w[s.memberId] ?? 0) + s.amount;
  return ratioSplit(amount, w, payerId);
}

export function settle(memberIds: string[], expenses: SharedExpense[]): SettlementResult {
  const paid: Record<string, number> = {};
  const share: Record<string, number> = {};
  for (const m of memberIds) {
    paid[m] = 0;
    share[m] = 0;
  }
  for (const e of expenses) {
    if (!e.amount) continue;
    paid[e.payerId] = (paid[e.payerId] ?? 0) + e.amount;
    const splits = e.splits?.length ? scaleSplits(e.splits, e.amount, e.payerId) : equalSplit(e.amount, memberIds, e.payerId);
    for (const s of splits) share[s.memberId] = (share[s.memberId] ?? 0) + s.amount;
  }
  const net: Record<string, number> = {};
  for (const m of Object.keys(paid)) net[m] = paid[m] - share[m];

  const creditors = Object.entries(net)
    .filter(([, v]) => v > 0)
    .map(([m, v]) => ({ m, v }))
    .sort((a, b) => b.v - a.v);
  const debtors = Object.entries(net)
    .filter(([, v]) => v < 0)
    .map(([m, v]) => ({ m, v: -v }))
    .sort((a, b) => b.v - a.v);
  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const a = Math.min(debtors[i].v, creditors[j].v);
    if (a > 0) transfers.push({ from: debtors[i].m, to: creditors[j].m, amount: a });
    debtors[i].v -= a;
    creditors[j].v -= a;
    if (!debtors[i].v) i++;
    if (!creditors[j].v) j++;
  }
  return { paid, share, net, transfers };
}
