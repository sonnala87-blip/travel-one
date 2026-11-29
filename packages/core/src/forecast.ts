/**
 * 7.6 BudgetForecastEngine: 실제 결제 내역이 바뀔 때마다 최종 예상 여행 비용을 다시 계산한다.
 *
 * 예상 최종 비용 = 실제 지출 + 확정 결제 예정 + 향후 필수 예상 + 남은 일수의 재량 지출 예상
 * 일평균 재량 지출 = (1−w)·계획값 + w·실적 평균, w = 경과 일수 / 전체 일수
 */

import type { BudgetSummary, LedgerEvent, TripLedger } from './ledger.js';

export type ForecastState = 'over' | 'on_track' | 'saving';

export interface Forecast {
  summary: BudgetSummary;
  today: number;
  dailyDiscretionary: number;
  remainingDiscretionary: number;
  projectedTotal: number;
  /** 전체 예산 − 비상금. */
  limit: number;
  /** limit − projectedTotal. 음수면 초과 예상. */
  variance: number;
  state: ForecastState;
  reasons: string[];
  alerts: string[];
}

export class BudgetForecastEngine {
  /** 절약 판단 기준: 전체 예산의 5%. */
  savingRatio = 0.05;

  run(ledger: TripLedger, userId = ledger.userId): Forecast {
    const summary = ledger.summary(userId);
    const days = ledger.trip.days;
    const today = ledger.today;
    const disc = ledger.discretionaryByDay(userId);
    const elapsed = Math.min(today, days);
    const pastDisc = disc.slice(0, elapsed).reduce((a, v) => a + v, 0);
    const plan = ledger.budget.plannedDailyDiscretionary;
    const w = elapsed / days;
    const avg = elapsed ? pastDisc / elapsed : plan;
    const daily = Math.round((1 - w) * plan + w * avg);
    const left = days - today;
    const todaySoFar = today < days ? disc[today] : 0;
    const remainingDiscretionary = left > 0 ? Math.max(0, daily - todaySoFar) + (left - 1) * daily : 0;
    const projectedTotal = summary.actualSpent + summary.scheduled + summary.essentialUpcoming + remainingDiscretionary;
    const limit = summary.total - summary.reserve;
    const variance = limit - projectedTotal;
    const state: ForecastState = variance < 0 ? 'over' : variance >= this.savingRatio * summary.total ? 'saving' : 'on_track';
    const reasons = [
      `실제 지출 ${summary.actualSpent}`,
      `확정 결제 예정 ${summary.scheduled}`,
      `향후 필수 예상 ${summary.essentialUpcoming}`,
      `남은 ${left}일 재량 지출 예상 ${remainingDiscretionary} (일평균 ${daily})`,
    ];
    const alerts = [...summary.alerts];
    if (state === 'over') alerts.unshift(`예상 최종 비용이 한도를 ${-variance} 넘습니다`);
    return { summary, today, dailyDiscretionary: daily, remainingDiscretionary, projectedTotal, limit, variance, state, reasons, alerts };
  }

  /** transaction.changed마다 자동 실행. 반환값으로 구독 해제. */
  attach(ledger: TripLedger, onForecast: (f: Forecast, e: LedgerEvent) => void): () => void {
    return ledger.subscribe((e) => {
      if (e.type === 'budget.changed' || e.type === 'data.wiped') onForecast(this.run(ledger), e);
    });
  }
}
