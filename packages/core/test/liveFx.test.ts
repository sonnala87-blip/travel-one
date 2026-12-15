import { afterEach, describe, expect, it } from 'vitest';
import { clearLiveKrwRates, fxRateInfo, parseFrankfurterKrw, sampleFxRates, setLiveKrwRates } from '../src/index.js';

describe('실시간 환율', () => {
  afterEach(() => clearLiveKrwRates());

  it('Frankfurter 응답을 1 단위 = ? 원으로 바꾼다', () => {
    const r = parseFrankfurterKrw({ amount: 1, base: 'KRW', date: '2026-12-15', rates: { JPY: 0.1, USD: 0.0008 } });
    expect(r?.asOf).toBe('2026-12-15');
    expect(r?.rates.JPY).toBeCloseTo(10);
    expect(r?.rates.USD).toBeCloseTo(1250);
    expect(parseFrankfurterKrw({ base: 'EUR', date: 'x', rates: {} })).toBeNull();
    expect(parseFrankfurterKrw(null)).toBeNull();
  });

  it('받은 환율은 이미 만든 환율표에도 바로 반영되고, 없는 통화는 예시 값', () => {
    const fx = sampleFxRates();
    expect(fx.rate('JPY', 'KRW')).toBe(9);
    expect(fxRateInfo('JPY').source).toBe('sample');
    setLiveKrwRates({ JPY: 9.4, USD: 1400 }, '2026-12-15');
    expect(fx.rate('JPY', 'KRW')).toBeCloseTo(9.4);
    expect(fx.rate('USD', 'JPY')).toBeCloseTo(1400 / 9.4);
    expect(fx.rate('VND', 'KRW')).toBe(0.055);
    expect(fxRateInfo('JPY')).toEqual({ source: 'live', asOf: '2026-12-15' });
    expect(fxRateInfo('VND').source).toBe('sample');
  });

  it('직접 넣은 환율이 가장 우선', () => {
    const fx = sampleFxRates();
    setLiveKrwRates({ JPY: 9.4 }, '2026-12-15');
    fx.set('JPY', 'KRW', 9.12);
    expect(fx.rate('JPY', 'KRW')).toBe(9.12);
  });

  it('이상한 값은 버린다', () => {
    setLiveKrwRates({ JPY: -1, USD: Number.NaN }, '2026-12-15');
    expect(sampleFxRates().rate('JPY', 'KRW')).toBe(9);
  });
});
