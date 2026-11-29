/**
 * 카드 결제 알림 형식. 아래 문구는 카드사별로 흔한 모양을 본떠 만든 예시다 (실제 알림 수집 전).
 * 실제 기기에서 형식이 다르면 여기에 그 문구를 추가하고 파서를 고친다.
 */
import { describe, expect, it } from 'vitest';
import { SignalParser, detectIssuer, looksLikePayment } from '../src/index.js';

const p = new SignalParser();
const at = (receivedAt = '2026-12-11T03:05:00Z', title?: string) => ({ source: 'notification' as const, receivedAt, title });

describe('카드 결제 알림 읽기', () => {
  const cases: Array<{ name: string; title?: string; text: string; want: Record<string, unknown>; issuer?: string }> = [
    { name: '대괄호 카드사 + 해외승인 + 통화 앞', text: '[신한카드] 1234 해외승인 홍*동 JPY 3,000 12/11 12:00 로손신주쿠점 누적 1,234,000원', want: { kind: 'auth', currency: 'JPY', amount: 3000, maskedCard: '1234', merchantName: '로손신주쿠점' }, issuer: '신한카드' },
    { name: '제목에 카드사, 본문 통화 뒤', title: 'KB국민카드', text: '5678 승인 3,000.00 JPY 12/11 12:00 FAMILYMART SHIBUYA', want: { currency: 'JPY', amount: 3000, maskedCard: '5678', merchantName: 'FAMILYMART SHIBUYA' }, issuer: 'KB국민카드' },
    { name: '가맹점이 금액 앞', text: '[현대카드] 이치란라멘 USD 12.50 승인 12/11 19:30 체크(9876)', want: { currency: 'USD', amount: 1250, maskedCard: '9876', merchantName: '이치란라멘' }, issuer: '현대카드' },
    { name: '원화 일시불 + 승인번호', text: '삼성카드 2468 승인 45,000원 일시불 12/11 13:20 스타벅스 강남점 승인번호 77001234', want: { currency: 'KRW', amount: 45000, maskedCard: '2468', externalTransactionId: '77001234', merchantName: '스타벅스 강남점' }, issuer: '삼성카드' },
    { name: '연도 포함 날짜', text: '[하나카드] 트래블로그 1357 해외승인 JPY 18,000 2026/12/11 20:10 야키니쿠 진', want: { amount: 18000, occurredAt: '2026-12-11T20:10:00+09:00', merchantName: '야키니쿠 진' }, issuer: '하나카드' },
    { name: '월·일 한글 날짜 + 취소', text: '롯데카드(1122) 승인취소 JPY 5,000 12월11일 15:00 돈키호테', want: { kind: 'cancel', amount: 5000, maskedCard: '1122', occurredAt: '2026-12-11T15:00:00+09:00', merchantName: '돈키호테' }, issuer: '롯데카드' },
    { name: '할부', text: '[우리카드] 3344 승인 120,000원 할부 3개월 12/11 10:00 면세점', want: { amount: 120000, merchantName: '면세점' }, issuer: '우리카드' },
    { name: '엔 기호', text: 'BC카드 승인 ¥1,200 12/11 08:30 스키야 ****4321', want: { currency: 'JPY', amount: 1200, maskedCard: '4321', merchantName: '스키야' }, issuer: 'BC카드' },
  ];
  for (const c of cases)
    it(c.name, () => {
      const r = p.parse(c.text, at(undefined, c.title));
      expect(r.signal).toMatchObject(c.want);
      if (c.issuer) expect(r.issuer).toBe(c.issuer);
      // 이름(홍*동)·누적 금액은 가맹점에 섞이지 않는다
      expect(r.signal!.merchantName).not.toMatch(/\*|누적|\d{1,3},\d{3}원/);
    });

  it('결제가 아닌 알림은 버린다 (인증번호·광고·청구 안내)', () => {
    for (const text of ['[신한카드] 인증번호 [123456]을 입력해 주세요', '(광고) 해외 결제 10% 캐시백 이벤트', '[KB국민카드] 12월 청구금액 1,234,000원 결제일 12/25', '[삼성카드] 결제 예정 금액 안내 500,000원']) {
      expect(looksLikePayment(text)).toBe(false);
      const r = p.parse(text, at());
      expect(r.signal).toBeNull();
    }
    expect(looksLikePayment('[신한카드] 1234 승인 JPY 3,000 12/11 12:00 로손')).toBe(true);
  });

  it('누적 금액을 결제 금액으로 착각하지 않는다', () => {
    const r = p.parse('신한카드 1234 승인 홍*동님 누적 2,000,000원 JPY 900 12/11 09:00 자판기', at());
    expect(r.signal).toMatchObject({ currency: 'JPY', amount: 900 });
  });

  it('1월에 받은 12월 31일 결제 알림은 작년 날짜', () => {
    const r = p.parse('[신한카드] 1234 승인 JPY 1,000 12/31 23:50 편의점', at('2027-01-01T00:10:00Z'));
    expect(r.signal!.occurredAt).toBe('2026-12-31T23:50:00+09:00');
  });

  it('카드사 이름 찾기', () => {
    expect(detectIssuer('NH농협카드 승인')).toBe('NH농협카드');
    expect(detectIssuer('알 수 없는 앱')).toBeUndefined();
  });
});
