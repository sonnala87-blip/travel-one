import { describe, expect, it } from 'vitest';
import { parseReceiptText } from '../src/index.js';

describe('영수증 글자 → 초안', () => {
  it('일본 편의점 영수증', () => {
    const g = parseReceiptText(['ローソン 銀座一丁目店', '電話:03-1234-5678', '2026年12月11日(金) 12:03', 'おにぎり ¥150', 'お茶 ¥140', '小計 ¥290', '消費税 ¥23', '合計 ¥313', 'お預り ¥1,000', 'お釣 ¥687']);
    expect(g).toMatchObject({ total: 313, currency: 'JPY', merchant: 'ローソン 銀座一丁目店', date: '2026-12-11' });
    expect(g.confidence).toBeGreaterThan(0.7);
  });

  it('합계가 다음 줄에 있는 한국 영수증', () => {
    const g = parseReceiptText(['스타벅스 광화문점', '사업자번호 123-45-67890', '2026.12.09 08:12', '아메리카노 4,700', '합계', '9,400원', '받은돈 10,000']);
    expect(g).toMatchObject({ total: 9400, currency: 'KRW', merchant: '스타벅스 광화문점', date: '2026-12-09' });
  });

  it('달러 소수 금액, TOTAL', () => {
    const g = parseReceiptText(['JOE\'S DINER', 'Burger 12.50', 'Subtotal 21.00', 'Tax 1.89', 'TOTAL $22.89'], 'USD');
    expect(g).toMatchObject({ total: 22.89, currency: 'USD', merchant: "JOE'S DINER" });
  });

  it('합계 줄이 없으면 통화 기호가 붙은 가장 큰 금액, 신뢰도 낮게', () => {
    const g = parseReceiptText(['Cafe', '¥480', '¥520'], 'JPY');
    expect(g.total).toBe(520);
    expect(g.confidence).toBeLessThan(0.7);
  });

  it('아무것도 못 읽으면 비운다', () => {
    expect(parseReceiptText([], 'JPY')).toMatchObject({ total: null, currency: 'JPY', merchant: null, date: null, confidence: 0 });
  });
});
