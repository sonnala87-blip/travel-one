/** 7.3 거래 상태 전이. 허용된 전이만 수행한다. */

import type { PaymentStatus } from './types.js';

const ALLOWED: Record<PaymentStatus, PaymentStatus[]> = {
  authorized: ['captured', 'voided', 'released', 'needs_review'],
  captured: ['partially_refunded', 'refunded', 'needs_review'],
  partially_refunded: ['partially_refunded', 'refunded'],
  refunded: [],
  voided: [],
  released: [],
  needs_review: ['authorized', 'captured', 'excluded'],
  excluded: ['authorized', 'captured'],
};

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: PaymentStatus,
    readonly to: PaymentStatus,
  ) {
    super(`허용되지 않는 상태 전이: ${from} → ${to}`);
  }
}

export const TransactionStateMachine = {
  canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
    return ALLOWED[from].includes(to);
  },
  assert(from: PaymentStatus, to: PaymentStatus): void {
    if (!ALLOWED[from].includes(to)) throw new InvalidTransitionError(from, to);
  },
  isTerminal(s: PaymentStatus): boolean {
    return ALLOWED[s].length === 0;
  },
};
