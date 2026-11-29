/**
 * WalletService: 현금·교통카드 잔액.
 * 환전·인출·충전은 자산 이동(지출 아님). 사용 시 가중평균 취득 원가로 기준통화 지출을 계산한다 (7.4).
 */

import type { CurrencyCode, Wallet, WalletKind } from './types.js';

export class InsufficientBalanceError extends Error {}

export class WalletService {
  readonly wallets = new Map<string, Wallet>();

  ensure(kind: WalletKind, currency: CurrencyCode, id?: string): Wallet {
    const wid = id ?? `${kind}-${currency}`;
    let w = this.wallets.get(wid);
    if (!w) {
      w = { id: wid, kind, currency, name: kind === 'cash' ? `현금 (${currency})` : `교통카드 (${currency})`, balance: 0, costBasis: 0 };
      this.wallets.set(wid, w);
    }
    return w;
  }

  /** 1 원통화 최소단위당 기준통화 원가. */
  averageCost(w: Wallet): number {
    return w.balance > 0 ? w.costBasis / w.balance : 0;
  }

  deposit(w: Wallet, amount: number, baseCost: number): void {
    w.balance += amount;
    w.costBasis += baseCost;
  }

  /** 잔액에서 빼고, 빠진 만큼의 기준통화 원가를 돌려준다. */
  withdraw(w: Wallet, amount: number): number {
    if (w.balance < amount) throw new InsufficientBalanceError(`${w.name} 잔액 부족: ${w.balance} < ${amount}`);
    const cost = amount === w.balance ? w.costBasis : Math.round(amount * this.averageCost(w));
    w.balance -= amount;
    w.costBasis -= cost;
    return cost;
  }

  /**
   * 실제 잔액 맞추기. 기록보다 적으면 차이를 '미분류 현금 지출'로 돌려준다 (기준통화 원가).
   * 많으면 원가 0으로 잔액만 늘린다.
   */
  adjust(w: Wallet, actualBalance: number): { diff: number; baseCost: number } {
    const diff = actualBalance - w.balance;
    if (diff < 0) return { diff, baseCost: this.withdraw(w, -diff) };
    w.balance = actualBalance;
    return { diff, baseCost: 0 };
  }

  list(): Wallet[] {
    return [...this.wallets.values()];
  }

  clear(): void {
    this.wallets.clear();
  }
}
