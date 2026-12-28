import { describe, expect, it } from 'vitest';
import { parseReceiptText } from '../src/receiptOcr';

describe('영수증 메뉴·금액 읽기', () => {
  it('한국 영수증: 상호·메뉴별 금액·총액', () => {
    const g = parseReceiptText(
      ['카페 모래알', '사업자번호 123-45-67890', '2026-12-17 14:02', '아메리카노 2 9,000', '카페라떼 1 5,000', '치즈케이크 6,500', '합계 20,500원', '카드 20,500'],
      'KRW',
    );
    expect(g.merchant).toBe('카페 모래알');
    expect(g.total).toBe(20500);
    expect(g.items).toEqual([
      { name: '아메리카노', price: 9000 },
      { name: '카페라떼', price: 5000 },
      { name: '치즈케이크', price: 6500 },
    ]);
  });
  it('일본 영수증: 이름 다음 줄 금액도 합친다', () => {
    const g = parseReceiptText(['ローソン 札幌店', 'おにぎり', '¥160', 'お茶 ¥140', '小計 ¥300', '合計 ¥324'], 'JPY');
    expect(g.total).toBe(324);
    expect(g.items.map((x) => x.name)).toEqual(['おにぎり', 'お茶']);
  });
});
