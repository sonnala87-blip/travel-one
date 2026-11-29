/** 카드 명세서 파일 읽기. 열 이름·형식은 카드사별로 흔한 모양을 본떠 만든 예시다. */
import { describe, expect, it } from 'vitest';
import { JST, createTokyoLedger, parseStatement, statementRows } from '../src/index.js';

const opts = { baseCurrency: 'KRW', defaultYear: 2026 };

describe('카드 명세서 읽기', () => {
  it('해외 이용내역 CSV: 열 이름 자동 인식, 현지 금액·원화 청구액·수수료', () => {
    const csv = [
      '﻿신한카드 해외이용내역,,,,,,,',
      '조회기간,2026.12.10 ~ 2026.12.14,,,,,,',
      '이용일자,이용시간,이용카드,이용가맹점,현지금액,통화,원화금액,해외이용수수료,승인번호',
      '2026.12.11,12:00,본인 1234,"LAWSON SHINJUKU, TOKYO","3,000",JPY,"27,360",342,77001234',
      '2026.12.12,19:30,본인 1234,ICHIRAN,"1,980",JPY,"18,058",226,77001240',
      '2026.12.13,10:00,본인 1234,DON QUIJOTE,"-5,000",JPY,"-45,600",0,77001250',
      '합계,,,,,,"-190",,',
    ].join('\n');
    const r = parseStatement(csv, opts);
    expect(r.signals).toHaveLength(3);
    expect(r.signals[0]).toMatchObject({ source: 'statement', kind: 'capture', currency: 'JPY', amount: 3000, confirmedBaseAmount: 27_702, maskedCard: '1234', externalTransactionId: '77001234', merchantName: 'LAWSON SHINJUKU, TOKYO', occurredAt: '2026-12-11T12:00:00+09:00' });
    expect(r.signals[2]).toMatchObject({ kind: 'refund', amount: 5000 });
    expect(r.rows.find((x) => x.status === 'skipped')?.reason).toBe('합계 행');
  });

  it('국내 이용내역: 원화 금액만 있으면 KRW', () => {
    const r = parseStatement('이용일,가맹점명,이용금액,카드번호\n12.09,인천공항 환전소,"50,000",****-****-****-9876\n', opts);
    expect(r.signals[0]).toMatchObject({ currency: 'KRW', amount: 50_000, confirmedBaseAmount: 50_000, maskedCard: '9876', occurredAt: '2026-12-09T12:00:00+09:00' });
  });

  it('엑셀로 저장된 HTML 표(.xls)도 읽는다', () => {
    const html = `<html><body><table><tr><th>승인일시</th><th>가맹점</th><th>해외이용금액</th><th>통화코드</th><th>청구금액(원)</th><th>구분</th></tr>
      <tr><td>2026-12-11 20:10</td><td>YAKINIKU&nbsp;JIN</td><td>18,000</td><td>JPY</td><td>164,160</td><td>정상</td></tr>
      <tr><td>2026-12-12 09:00</td><td>SUKIYA</td><td>600</td><td>JPY</td><td>5,472</td><td>취소</td></tr></table></body></html>`;
    expect(statementRows(html)[1][1]).toBe('YAKINIKU JIN');
    const r = parseStatement(html, opts);
    expect(r.signals.map((s) => [s.kind, s.merchantName, s.amount, s.confirmedBaseAmount])).toEqual([
      ['capture', 'YAKINIKU JIN', 18000, 164_160],
      ['refund', 'SUKIYA', 600, 5_472],
    ]);
  });

  it('열을 못 찾으면 이유를 알려준다', () => {
    const r = parseStatement('a,b,c\n1,2,3', opts);
    expect(r.signals).toHaveLength(0);
    expect(r.rows[0].reason).toContain('찾지 못했어요');
  });

  it('카드 전체 번호가 있어도 끝 4자리만 남긴다', () => {
    const r = parseStatement('이용일,가맹점명,이용금액,카드번호\n2026.12.09,편의점,"3,000",1234-5678-9012-3456\n', opts);
    expect(r.signals[0].maskedCard).toBe('3456');
    expect(JSON.stringify(r)).not.toContain('5678-9012');
  });

  it('승인 알림이 먼저 온 결제는 명세서로 확정 금액이 반영된다 (새 거래가 생기지 않음)', () => {
    const l = createTokyoLedger();
    l.ingest({ source: 'notification', kind: 'auth', externalTransactionId: '77001234', merchantName: 'LAWSON SHINJUKU, TOKYO', amount: 3000, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-11T12:00') });
    const r = parseStatement('이용일자,이용시간,이용가맹점,현지금액,통화,원화금액,해외이용수수료,승인번호,카드번호\n2026.12.11,12:00,"LAWSON SHINJUKU, TOKYO","3,000",JPY,"27,360",342,77001234,1234', opts);
    for (const s of r.signals) l.ingest(s);
    const txs = l.list();
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ paymentStatus: 'captured', confirmedBaseAmount: 27_702 });
  });
});
