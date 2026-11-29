/** 예약 확인 메일 읽기. 메일 문구는 사이트별 흔한 모양을 본떠 만든 예시다 (실제 메일 원문 아님). */
import { describe, expect, it } from 'vitest';
import { bookingKey, bookingToLedger, createTokyoLedger, htmlToText, parseBookingEmail } from '../src/index.js';

const at = '2026-11-20T10:00:00+09:00';

describe('예약 확인 메일 읽기', () => {
  it('아고다 숙소 확정 (한국어)', () => {
    const p = parseBookingEmail({
      from: 'Agoda <no-reply@agoda-emails.com>',
      subject: '[아고다] 예약 확정 - 신주쿠 그랜드 호텔 (예약 번호 1234567890)',
      text: `홍길동 고객님, 예약이 확정되었습니다.
예약 번호: 1234567890
체크인: 2026년 12월 10일 (목) 15:00 이후
체크아웃: 2026년 12월 14일 (월) 11:00 이전
객실: 디럭스 더블룸 1개, 4박
무료 취소: 2026년 12월 7일까지
총 결제 금액
KRW 612,400
결제 카드 ****-****-****-1234`,
      receivedAt: at,
    });
    expect(p).toMatchObject({ providerId: 'agoda', kind: 'hotel', status: 'confirmed', bookingRef: '1234567890', startDate: '2026-12-10', endDate: '2026-12-14', amount: 612_400, currency: 'KRW', manageUrl: 'https://www.agoda.com/account/bookings.html', confidence: 1 });
    expect(p.title).toBe('신주쿠 그랜드 호텔');
  });

  it('Gmail로 전달한 Booking.com 영문 메일, 현장 결제(후불)', () => {
    const p = parseBookingEmail({
      from: 'Son <me@gmail.com>',
      subject: 'Fwd: Your booking is confirmed at Hotel Gracery Shinjuku',
      text: `---------- Forwarded message ---------
From: Booking.com <noreply@booking.com>
Date: Fri, Nov 20, 2026
Subject: Your booking is confirmed at Hotel Gracery Shinjuku

Booking number: 4021.889.123
Confirmation number: 4021889123
Check-in Thu, Dec 10, 2026 from 14:00
Check-out Mon, Dec 14, 2026 until 11:00
Total price JPY 96,800
You'll pay at the property. Payment will be charged in the property's local currency.`,
      receivedAt: at,
    });
    expect(p).toMatchObject({ providerId: 'booking', status: 'pay_later', bookingRef: '4021889123', startDate: '2026-12-10', endDate: '2026-12-14', amount: 96_800, currency: 'JPY' });
    expect(p.title).toBe('Hotel Gracery Shinjuku');
  });

  it('항공권 e-티켓 (대한항공)', () => {
    const p = parseBookingEmail({
      from: '대한항공 <noreply@koreanair.com>',
      subject: '[대한항공] 항공권 구매 완료 안내',
      text: `예약번호 : ABC123
여정: 서울/인천(ICN) → 도쿄/나리타(NRT) KE703 2026.12.10 09:00 출발
여정: 도쿄/나리타(NRT) → 서울/인천(ICN) KE704 2026.12.14 14:30 출발
결제 금액 452,300원`,
      receivedAt: at,
    });
    expect(p).toMatchObject({ providerId: 'koreanair', kind: 'flight', status: 'confirmed', bookingRef: 'ABC123', startDate: '2026-12-10', amount: 452_300, currency: 'KRW' });
  });

  it('마이리얼트립 투어, 연도 없는 날짜', () => {
    const p = parseBookingEmail({
      from: '마이리얼트립 <help@myrealtrip.com>',
      subject: '[마이리얼트립] 예약이 확정되었습니다 - 도쿄 하코네 1일 버스투어',
      text: '예약번호 MRT-88231\n이용일 12월 12일\n결제금액 89,000원',
      receivedAt: at,
    });
    expect(p).toMatchObject({ providerId: 'myrealtrip', kind: 'activity', bookingRef: 'MRT-88231', startDate: '2026-12-12', amount: 89_000 });
    expect(p.title).toBe('도쿄 하코네 1일 버스투어');
  });

  it('취소 메일은 환불 금액을 쓴다. 확정 메일의 "무료 취소" 안내는 취소가 아니다', () => {
    const c = parseBookingEmail({
      from: 'no-reply@agoda.com',
      subject: '[아고다] 예약 취소 완료 (예약 번호 1234567890)',
      text: '예약 번호: 1234567890\n예약이 취소되었습니다.\n환불 금액: KRW 612,400\n환불은 카드사 사정에 따라 3~7영업일 걸립니다.',
      receivedAt: '2026-12-01T09:00:00+09:00',
    });
    expect(c).toMatchObject({ status: 'cancelled', bookingRef: '1234567890', amount: 612_400 });
    const ok = parseBookingEmail({ from: 'no-reply@agoda.com', subject: '무료 취소 가능한 예약이 확정되었습니다', text: '예약 번호: 99887766\n취소 규정: 12월 7일까지 무료 취소\n총 금액 KRW 100,000', receivedAt: at });
    expect(ok.status).toBe('confirmed');
  });

  it('HTML 메일', () => {
    const html = `<html><head><style>td{color:red}</style></head><body><table>
      <tr><td>Booking ID</td><td><b>KL-552190</b></td></tr>
      <tr><td>Activity date</td><td>Dec 11, 2026</td></tr>
      <tr><td>Total paid</td><td>US$ 45.50</td></tr></table></body></html>`;
    expect(htmlToText(html)).toContain('Booking ID KL-552190');
    const p = parseBookingEmail({ from: 'Klook <noreply@klook.com>', subject: 'Booking confirmed: teamLab Planets Tokyo', html, receivedAt: at });
    expect(p).toMatchObject({ providerId: 'klook', kind: 'activity', bookingRef: 'KL-552190', startDate: '2026-12-11', amount: 4550, currency: 'USD' });
    expect(p.title).toBe('teamLab Planets Tokyo');
  });

  it('광고·비밀번호 메일은 무시하고, 카드번호처럼 긴 숫자는 예약 번호로 쓰지 않는다', () => {
    expect(parseBookingEmail({ from: 'promo@agoda.com', subject: '(광고) 도쿄 호텔 특가 알림', text: '최대 50% 할인', receivedAt: at }).ignoredReason).toBeTruthy();
    expect(parseBookingEmail({ from: 'x@koreanair.com', subject: '비밀번호 재설정 안내', text: '인증 번호 123456', receivedAt: at }).ignoredReason).toBeTruthy();
    const p = parseBookingEmail({ from: 'a@hotel.example', subject: '예약 확인', text: '예약 번호: 4111111111111111\n총 금액 50,000원\n체크인 2026-12-10', receivedAt: at });
    expect(p.bookingRef).toBeUndefined();
    expect(p.missing).toEqual(['provider', 'bookingRef']);
  });

  it('제목에서 이름·전화번호 같은 개인정보는 지운다', () => {
    const p = parseBookingEmail({ from: 'no-reply@agoda.com', subject: '홍*동님 예약 확정 010-1234-5678 도쿄 호텔', text: '예약 번호 55667788 총 금액 KRW 1,000', receivedAt: at });
    expect(p.title).not.toMatch(/010|홍/);
  });
});

describe('예약 → 원장', () => {
  it('확정 → 결제, 같은 예약의 취소 → 그 거래가 취소된다', () => {
    const ledger = createTokyoLedger({ seed: false });
    const base = { from: 'no-reply@agoda.com', text: '예약 번호: 1234567890\n체크인 2026년 12월 10일\n총 결제 금액 KRW 612,400' };
    const ok = parseBookingEmail({ ...base, subject: '[아고다] 예약 확정 - 신주쿠 호텔', receivedAt: at });
    const { signal } = bookingToLedger(ok);
    expect(signal).toMatchObject({ source: 'email', kind: 'purchase', amount: 612_400, currency: 'KRW', externalTransactionId: 'booking:agoda:1234567890', category: '숙박' });
    const r1 = ledger.ingest(signal!);
    expect(r1.transaction).toBeTruthy();

    const cancel = parseBookingEmail({ ...base, subject: '[아고다] 예약 취소 완료', text: `${base.text}\n예약이 취소되었습니다.\n환불 금액: KRW 612,400`, receivedAt: '2026-12-01T09:00:00+09:00' });
    const r2 = ledger.applyBooking(cancel);
    expect(r2.kind).toBe('signal');
    const t = ledger.snapshot().transactions.find((x) => x.transactionId === r1.transaction!.transactionId)!;
    expect(t.paymentStatus).toBe('refunded');
  });

  it('후불 → 결제 예정 금액', () => {
    const p = parseBookingEmail({ from: 'noreply@booking.com', subject: 'Your booking is confirmed', text: 'Confirmation number: 4021889123\nCheck-in Dec 10, 2026\nTotal price JPY 96,800\nPay at the property', receivedAt: at });
    const { scheduled, signal } = bookingToLedger(p);
    expect(signal).toBeUndefined();
    expect(scheduled).toMatchObject({ dueDate: '2026-12-10', amount: 96_800, linkedBookingId: bookingKey(p) });
    // 원장에 넣으면 기준 통화(원)로 바꾸고, 같은 메일을 다시 넣어도 하나만 남는다
    const ledger = createTokyoLedger();
    const before = ledger.scheduledPayments.length;
    const r = ledger.applyBooking(p);
    expect(r).toMatchObject({ kind: 'scheduled', scheduled: { amount: 871_200 } });
    ledger.applyBooking(p);
    expect(ledger.scheduledPayments.length).toBe(before + 1);
  });
});
