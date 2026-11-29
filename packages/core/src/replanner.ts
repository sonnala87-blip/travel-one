/**
 * 7.7 ItineraryReplanner: 남은 예산에 맞춰 일정 재설계 제안.
 *
 * - 대상: 남은 일정 중 isPaid=false, isUserLocked=false 항목만. 결제 완료·고정 일정은 절대 바꾸지 않는다.
 * - 초과: 대체안을 (절감액 ÷ 만족도 손실) 큰 순서로 담아 부족액을 채운다.
 * - 절약: 사용자가 업그레이드 추천을 켠 경우에만, 여유액의 70% 한도에서 업그레이드 제안.
 * - 제안만 만들고 자동 적용하지 않는다. 예약 변경·추가 결제가 필요한 항목은 별도 승인 후 적용.
 *
 * 대체 장소 후보 생성은 v0.2 AI 일정 엔진이 CandidateProvider로 붙는다.
 */

import { BudgetForecastEngine, type Forecast } from './forecast.js';
import type { TripLedger } from './ledger.js';
import type { ItineraryItem, ReplanOption } from './types.js';

export interface ReplanChange {
  itemId: string;
  day: number;
  from: string;
  to: string;
  /** 비용 변화 (음수 = 절감). */
  delta: number;
  requiresBookingChange: boolean;
  picked: boolean;
  kind: 'save' | 'upgrade';
}

export interface ReplanProposal {
  id: string;
  mode: 'save' | 'upgrade' | 'none';
  forecast: Forecast;
  /** save: 부족액 / upgrade: 사용 한도. */
  target: number;
  achieved: number;
  covered: boolean;
  changes: ReplanChange[];
  /** 바꾸지 않은 결제 완료·고정 일정. */
  kept: string[];
}

/** v0.2 AI 일정 엔진 연동 지점: 항목별 대체·업그레이드 후보 제공. */
export interface CandidateProvider {
  alternative(item: ItineraryItem): ReplanOption | undefined;
  upgrade(item: ItineraryItem): ReplanOption | undefined;
}

export const builtInCandidates: CandidateProvider = {
  alternative: (i) => i.alternative,
  upgrade: (i) => i.upgrade,
};

export class ApprovalRequiredError extends Error {
  constructor(readonly items: ReplanChange[]) {
    super(`예약 변경·추가 결제가 필요한 항목 ${items.length}건은 사용자 승인이 필요합니다`);
  }
}

export class ItineraryReplanner {
  private seq = 0;
  upgradeOptIn = false;
  upgradeShare = 0.7;

  constructor(
    private engine = new BudgetForecastEngine(),
    private candidates: CandidateProvider = builtInCandidates,
  ) {}

  propose(ledger: TripLedger, mode?: 'save' | 'upgrade'): ReplanProposal {
    const f = this.engine.run(ledger);
    const today = ledger.today;
    const upcoming = ledger.itinerary.filter((i) => i.day >= today);
    const kept = upcoming.filter((i) => i.isPaid || i.isUserLocked).map((i) => i.title);
    const pool = upcoming.filter((i) => !i.isPaid && !i.isUserLocked && !i.original);
    const id = `rp${++this.seq}`;
    const want = mode ?? (f.state === 'over' ? 'save' : f.state === 'saving' && this.upgradeOptIn ? 'upgrade' : 'none');

    if (want === 'save') {
      const need = Math.max(0, -f.variance);
      const items = pool
        .map((i) => ({ i, alt: this.candidates.alternative(i) }))
        .filter((x): x is { i: ItineraryItem; alt: ReplanOption } => !!x.alt && x.alt.estimatedCost < x.i.estimatedCost)
        .map(({ i, alt }) => ({
          ratio: (i.estimatedCost - alt.estimatedCost) / (i.satisfactionLoss ?? 1),
          change: { itemId: i.id, day: i.day, from: i.title, to: alt.title, delta: alt.estimatedCost - i.estimatedCost, requiresBookingChange: !!alt.requiresBookingChange, picked: false, kind: 'save' as const },
        }))
        .sort((a, b) => b.ratio - a.ratio)
        .map((x) => x.change);
      let got = 0;
      for (const c of items) {
        c.picked = got < need;
        if (c.picked) got -= c.delta;
      }
      return { id, mode: 'save', forecast: f, target: need, achieved: got, covered: got >= need, changes: items, kept };
    }

    if (want === 'upgrade') {
      const cap = Math.max(0, Math.floor(this.upgradeShare * f.variance));
      const items = pool
        .map((i) => ({ i, up: this.candidates.upgrade(i) }))
        .filter((x): x is { i: ItineraryItem; up: ReplanOption } => !!x.up)
        .map(({ i, up }) => ({ itemId: i.id, day: i.day, from: i.title, to: up.title, delta: up.estimatedCost - i.estimatedCost, requiresBookingChange: !!up.requiresBookingChange, picked: false, kind: 'upgrade' as const }))
        .sort((a, b) => a.delta - b.delta);
      let used = 0;
      for (const c of items) {
        c.picked = used + c.delta <= cap;
        if (c.picked) used += c.delta;
      }
      return { id, mode: 'upgrade', forecast: f, target: cap, achieved: used, covered: true, changes: items, kept };
    }

    return { id, mode: 'none', forecast: f, target: 0, achieved: 0, covered: true, changes: [], kept };
  }

  /**
   * 사용자가 고른 항목만 적용. 예약 변경이 필요한 항목은 approvedBookingChanges=true일 때만.
   * 결제 완료·고정 일정은 어떤 경우에도 바꾸지 않는다.
   */
  apply(ledger: TripLedger, proposal: ReplanProposal, itemIds: string[], opts: { approvedBookingChanges?: boolean } = {}): ItineraryItem[] {
    const chosen = proposal.changes.filter((c) => itemIds.includes(c.itemId));
    const needApproval = chosen.filter((c) => c.requiresBookingChange);
    if (needApproval.length && !opts.approvedBookingChanges) throw new ApprovalRequiredError(needApproval);
    const changed: ItineraryItem[] = [];
    for (const c of chosen) {
      const it = ledger.itinerary.find((i) => i.id === c.itemId);
      if (!it || it.isPaid || it.isUserLocked) continue;
      const opt = c.kind === 'upgrade' ? this.candidates.upgrade(it) : this.candidates.alternative(it);
      if (!opt) continue;
      it.original = { title: it.title, estimatedCost: it.estimatedCost };
      it.title = opt.title;
      it.estimatedCost = opt.estimatedCost;
      changed.push(it);
    }
    return changed;
  }

  /** 적용한 변경 되돌리기. */
  undo(ledger: TripLedger, itemId: string): boolean {
    const it = ledger.itinerary.find((i) => i.id === itemId);
    if (!it?.original) return false;
    it.title = it.original.title;
    it.estimatedCost = it.original.estimatedCost;
    delete it.original;
    return true;
  }
}
