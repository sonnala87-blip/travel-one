/**
 * 예약 확인 메일 읽기.
 *
 * 사용자가 예약 확인 메일을 전용 주소로 전달(또는 붙여넣기)하면, 어느 사이트의 어떤 예약인지,
 * 결제가 끝났는지(확정)·현장 결제인지(후불)·취소인지, 예약 번호·날짜·금액을 뽑는다.
 *
 * - 메일 본문은 이 함수 안에서만 쓰고 저장하지 않는다. 결과에는 뽑아낸 값만 들어 있다.
 * - 메일 속 링크는 피싱일 수 있어 쓰지 않는다. 예약 관리·환불 바로가기는 아래 목록의 공식 주소만 쓴다.
 * - 앱은 예약 변경·취소·환불을 하지 않는다. 사용자가 해당 사이트에서 직접 한다.
 *
 * 사이트 목록과 문구는 흔한 형식을 모은 것이다. 실제 메일에서 못 읽는 경우가 있으면 여기에 추가한다.
 */
import { toMinor } from './money.js';
import { redactText } from './pii.js';
import type { CurrencyCode, PaymentSignal, ScheduledPayment } from './types.js';

export type BookingKind = 'flight' | 'hotel' | 'activity' | 'transport' | 'rental' | 'package' | 'other';
export type BookingEmailStatus = 'confirmed' | 'pay_later' | 'cancelled';

export interface BookingProvider {
  id: string;
  name: string;
  kind: BookingKind;
  /** 보내는 주소 도메인 (하위 도메인 포함해 맞춘다). */
  domains: string[];
  /** 본문·제목에서 알아볼 이름. */
  aliases: string[];
  /** 예약 관리(취소·환불 신청) 공식 페이지. */
  manageUrl: string;
}

export const BOOKING_PROVIDERS: BookingProvider[] = [
  { id: 'agoda', name: '아고다', kind: 'hotel', domains: ['agoda.com', 'agoda-emails.com'], aliases: ['agoda', '아고다'], manageUrl: 'https://www.agoda.com/account/bookings.html' },
  { id: 'booking', name: 'Booking.com', kind: 'hotel', domains: ['booking.com'], aliases: ['booking.com', '부킹닷컴'], manageUrl: 'https://secure.booking.com/mytrips.html' },
  { id: 'expedia', name: '익스피디아', kind: 'hotel', domains: ['expedia.com', 'expedia.co.kr', 'expediamail.com'], aliases: ['expedia', '익스피디아'], manageUrl: 'https://www.expedia.co.kr/trips' },
  { id: 'hotels', name: '호텔스닷컴', kind: 'hotel', domains: ['hotels.com', 'hotelsmail.com'], aliases: ['hotels.com', '호텔스닷컴'], manageUrl: 'https://kr.hotels.com/trips' },
  { id: 'tripcom', name: '트립닷컴', kind: 'hotel', domains: ['trip.com', 'ctrip.com'], aliases: ['trip.com', '트립닷컴'], manageUrl: 'https://kr.trip.com/order/all' },
  { id: 'airbnb', name: '에어비앤비', kind: 'hotel', domains: ['airbnb.com', 'airbnb.co.kr'], aliases: ['airbnb', '에어비앤비'], manageUrl: 'https://www.airbnb.co.kr/trips' },
  { id: 'yanolja', name: '야놀자', kind: 'hotel', domains: ['yanolja.com'], aliases: ['야놀자', 'yanolja'], manageUrl: 'https://www.yanolja.com/mypage' },
  { id: 'yeogi', name: '여기어때', kind: 'hotel', domains: ['goodchoice.kr', 'yeogi.com'], aliases: ['여기어때'], manageUrl: 'https://www.yeogi.com/my-page' },
  { id: 'myrealtrip', name: '마이리얼트립', kind: 'activity', domains: ['myrealtrip.com'], aliases: ['마이리얼트립', 'myrealtrip'], manageUrl: 'https://www.myrealtrip.com/reservations' },
  { id: 'klook', name: '클룩', kind: 'activity', domains: ['klook.com'], aliases: ['klook', '클룩'], manageUrl: 'https://www.klook.com/ko/orders/' },
  { id: 'kkday', name: 'KKday', kind: 'activity', domains: ['kkday.com'], aliases: ['kkday'], manageUrl: 'https://www.kkday.com/ko/member/order' },
  { id: 'interpark', name: '인터파크', kind: 'package', domains: ['interpark.com'], aliases: ['인터파크', 'interpark'], manageUrl: 'https://travel.interpark.com/mypage' },
  { id: 'hanatour', name: '하나투어', kind: 'package', domains: ['hanatour.com'], aliases: ['하나투어'], manageUrl: 'https://www.hanatour.com/mypage' },
  { id: 'modetour', name: '모두투어', kind: 'package', domains: ['modetour.com'], aliases: ['모두투어'], manageUrl: 'https://www.modetour.com/mypage' },
  { id: 'koreanair', name: '대한항공', kind: 'flight', domains: ['koreanair.com'], aliases: ['대한항공', 'korean air'], manageUrl: 'https://www.koreanair.com/booking/manage' },
  { id: 'asiana', name: '아시아나항공', kind: 'flight', domains: ['flyasiana.com'], aliases: ['아시아나', 'asiana'], manageUrl: 'https://flyasiana.com/C/KR/KO/reservation/list' },
  { id: 'jejuair', name: '제주항공', kind: 'flight', domains: ['jejuair.net'], aliases: ['제주항공', 'jeju air'], manageUrl: 'https://www.jejuair.net/ko/mypage/reservation.do' },
  { id: 'jinair', name: '진에어', kind: 'flight', domains: ['jinair.com'], aliases: ['진에어', 'jin air'], manageUrl: 'https://www.jinair.com/booking/reservationList' },
  { id: 'twayair', name: '티웨이항공', kind: 'flight', domains: ['twayair.com'], aliases: ['티웨이', "t'way"], manageUrl: 'https://www.twayair.com/app/booking/reservationList' },
  { id: 'airbusan', name: '에어부산', kind: 'flight', domains: ['airbusan.com'], aliases: ['에어부산', 'air busan'], manageUrl: 'https://www.airbusan.com/content/individual/reservation/list' },
  { id: 'airseoul', name: '에어서울', kind: 'flight', domains: ['flyairseoul.com'], aliases: ['에어서울', 'air seoul'], manageUrl: 'https://flyairseoul.com' },
  { id: 'eastarjet', name: '이스타항공', kind: 'flight', domains: ['eastarjet.com'], aliases: ['이스타항공', 'eastar'], manageUrl: 'https://www.eastarjet.com' },
  { id: 'jal', name: 'JAL', kind: 'flight', domains: ['jal.com', 'jal.co.jp'], aliases: ['japan airlines', '일본항공'], manageUrl: 'https://www.jal.co.jp/kr/ko/' },
  { id: 'ana', name: 'ANA', kind: 'flight', domains: ['ana.co.jp'], aliases: ['all nippon', '전일본공수'], manageUrl: 'https://www.ana.co.jp/ko/kr/' },
  { id: 'peach', name: '피치항공', kind: 'flight', domains: ['flypeach.com'], aliases: ['peach aviation', '피치항공'], manageUrl: 'https://www.flypeach.com/ko' },
];

export interface BookingEmailInput {
  /** 보낸 사람 (전달한 메일이면 전달한 사람). */
  from?: string;
  subject?: string;
  text?: string;
  html?: string;
  /** 메일을 받은 시각 (ISO). */
  receivedAt: string;
}

export interface ParsedBookingEmail {
  /** 알아본 예약 사이트 (못 찾으면 없음). */
  providerId?: string;
  providerName?: string;
  kind: BookingKind;
  status: BookingEmailStatus;
  /** 예약 번호. */
  bookingRef?: string;
  /** 보여줄 이름 (숙소·항공편·상품). 개인정보는 지운다. */
  title: string;
  /** 체크인·출발일 (YYYY-MM-DD). */
  startDate?: string;
  /** 체크아웃·귀국일 (YYYY-MM-DD). */
  endDate?: string;
  /** 결제(또는 결제 예정·환불) 금액, 원 통화 최소 단위. */
  amount?: number;
  currency?: CurrencyCode;
  /** 공식 예약 관리 페이지. 메일 속 링크는 쓰지 않는다. */
  manageUrl?: string;
  receivedAt: string;
  /** 0~1. 사이트·예약 번호·금액·날짜를 얼마나 찾았는지. */
  confidence: number;
  missing: Array<'provider' | 'bookingRef' | 'amount' | 'date'>;
  /** 예약 메일로 보이지 않으면 이유. 이때 나머지 값은 믿지 않는다. */
  ignoredReason?: string;
}

/** HTML 메일 → 줄 단위 텍스트. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n');
}

const domainOf = (addr: string) => addr.match(/@([\w.-]+\.[a-z]{2,})/i)?.[1].toLowerCase();
const matchesDomain = (d: string, list: string[]) => list.some((x) => d === x || d.endsWith(`.${x}`));

/** 보낸 주소, 전달 메일 안의 원래 보낸 주소, 본문 이름 순서로 사이트를 찾는다. */
export function detectBookingProvider(from: string | undefined, text: string): BookingProvider | undefined {
  const domains: string[] = [];
  const d0 = from && domainOf(from);
  if (d0) domains.push(d0);
  // 전달한 메일 안의 원래 헤더: "From: Agoda <no-reply@agoda.com>", "보낸사람: ..."
  for (const m of text.matchAll(/(?:^|\n)\s*(?:from|보낸\s*사람|발신자?)\s*[:：][^\n]*?([\w.+-]+@[\w.-]+\.[a-z]{2,})/gi)) domains.push(m[1].split('@')[1].toLowerCase());
  for (const d of domains) {
    const p = BOOKING_PROVIDERS.find((x) => matchesDomain(d, x.domains));
    if (p) return p;
  }
  const low = text.toLowerCase();
  return BOOKING_PROVIDERS.find((p) => p.aliases.some((a) => low.includes(a.toLowerCase())));
}

const CANCELLED = /예약\s*(이\s*)?취소|취소\s*(가\s*)?(완료|확정|되었|처리)|환불\s*(완료|예정|안내)|cancell?ation\s*(confirm|complete)|(has been|was|is)\s*cancell?ed|booking\s*cancell?ed|reservation\s*cancell?ed|refund\s*(issued|processed)/i;
const STRONG_CANCEL = /예약\s*(이|을)?\s*취소\s*(되었|됐|완료|처리되었)|취소\s*(가|를)?\s*완료|(has been|was)\s*cancell?ed|cancell?ation\s*(is\s*)?confirmed|we('ve| have)\s*cancell?ed/i;
const PAY_LATER = /현장\s*결제|체크인\s*(시|때)\s*결제|숙소에서\s*결제|나중에\s*결제|결제\s*예정(일)?|pay\s*(at\s*(the\s*)?(property|hotel)|later|on\s*arrival)|payment\s*(due|will\s*be\s*(charged|taken))|you('ll| will)\s*pay/i;
const BOOKING_WORDS = /예약|예매|구매|결제|항공권|e-?ticket|탑승|체크인|check-?in|booking|reservation|itinerary|confirmation|order|receipt/i;
const NOT_BOOKING = /(광고)|뉴스레터|newsletter|특가\s*알림|프로모션|promotion|unsubscribe\s*from\s*promotional|쿠폰\s*(이\s*)?도착|비밀번호\s*(재설정|변경)|password\s*reset|인증\s*번호|verification\s*code/i;

const REF_LABEL = /(?:예약\s*번호|예약\s*코드|예매\s*번호|주문\s*번호|확인\s*번호|booking\s*(?:id|number|no\.?|reference|ref\.?)|confirmation\s*(?:number|code|no\.?)|reservation\s*(?:number|code|no\.?)|itinerary\s*(?:number|no\.?|#)|order\s*(?:number|no\.?|id)|pnr|항공권\s*예약\s*번호)\s*[:：#]?\s*([A-Z0-9][A-Z0-9.-]{3,24}[A-Z0-9])/i;

const CODES = '(KRW|JPY|USD|EUR|GBP|CNY|HKD|TWD|THB|VND|SGD|PHP|MYR|IDR|AUD|CAD|CHF|NZD)';
const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
const SYMBOLS: Record<string, CurrencyCode> = { '₩': 'KRW', '¥': 'JPY', '円': 'JPY', '엔': 'JPY', 원: 'KRW', 'US$': 'USD', $: 'USD', '€': 'EUR', '£': 'GBP', 달러: 'USD', 바트: 'THB', 동: 'VND' };

/** "KRW 245,000", "₩245,000", "245,000원", "JPY 32,400", "US$123.45", "32,400엔" */
function amountIn(s: string): { currency: CurrencyCode; value: number } | null {
  const t = s.replace(/\s+/g, ' ');
  const tries: Array<[RegExp, (m: RegExpMatchArray) => [string, string]]> = [
    [new RegExp(`${CODES}\\s?${NUM}(?![\\d/:])`, 'i'), (m) => [m[1].toUpperCase(), m[2]]],
    [new RegExp(`${NUM}\\s?${CODES}\\b`, 'i'), (m) => [m[2].toUpperCase(), m[1]]],
    [new RegExp(`(US\\$|₩|¥|€|£|\\$)\\s?${NUM}`), (m) => [SYMBOLS[m[1]], m[2]]],
    [new RegExp(`${NUM}\\s?(원|円|엔|달러|바트|동)(?![가-힣])`), (m) => [SYMBOLS[m[2]], m[1]]],
  ];
  for (const [re, pick] of tries) {
    const m = t.match(re);
    if (m) {
      const [currency, num] = pick(m);
      const value = Number(num.replace(/,/g, ''));
      if (value > 0) return { currency, value };
    }
  }
  return null;
}

const TOTAL_LABEL = /(총\s*(결제\s*)?(금액|요금|액)|결제\s*(하신\s*)?금액|최종\s*(결제\s*)?금액|합계|총계|grand\s*total|total\s*(price|amount|cost|charged|paid|payable)?|amount\s*(paid|charged|due)|you\s*paid|charged)/i;
const REFUND_LABEL = /(환불\s*(예정\s*)?금액|refund(ed)?\s*(amount)?|취소\s*금액)/i;
const DUE_LABEL = /(현장\s*결제\s*금액|결제\s*예정\s*금액|숙소에서\s*결제|pay\s*at\s*(the\s*)?property|amount\s*due|balance\s*due|due\s*at)/i;

/** 레이블이 있는 줄에서 금액을 찾는다 (같은 줄 또는 다음 줄). 여러 개면 마지막 합계를 쓴다. */
function labelledAmount(lines: string[], label: RegExp): { currency: CurrencyCode; value: number } | null {
  let found: { currency: CurrencyCode; value: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(label);
    if (!m) continue;
    const after = lines[i].slice((m.index ?? 0) + m[0].length);
    const a = amountIn(after) ?? (after.trim() === '' || /^[\s:：]*$/.test(after) ? amountIn(lines[i + 1] ?? '') : null);
    if (a) found = a;
  }
  return found;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${p2(m)}-${p2(d)}` : null);

/** 본문 속 날짜를 순서대로 (중복 제거). 연도가 없으면 받은 날 이후로 가장 가까운 해. */
function datesIn(text: string, receivedAt: string): string[] {
  const out: Array<{ at: number; d: string }> = [];
  const ry = Number(receivedAt.slice(0, 4)) || new Date().getFullYear();
  const rDay = receivedAt.slice(0, 10);
  const yearless = (m: number, d: number) => {
    const s = iso(ry, m, d);
    if (!s) return null;
    // 예약 날짜는 보통 앞으로의 날짜: 받은 날보다 이르면 다음 해 (11월에 받은 메일의 "1월 5일" → 다음 해)
    return s < rDay ? iso(ry + 1, m, d) : s;
  };
  const push = (at: number, d: string | null) => d && out.push({ at, d });
  for (const m of text.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g)) push(m.index!, iso(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) push(m.index!, yearless(+m[1], +m[2]));
  // 12/12 (월/일). 2026/12/12나 1/2/3 같은 긴 표기는 빼고
  for (const m of text.matchAll(/(?<![\d/.])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) push(m.index!, yearless(+m[1], +m[2]));
  for (const m of text.matchAll(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d{2})\b/gi)) push(m.index!, iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]));
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/gi)) push(m.index!, iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]));
  out.sort((a, b) => a.at - b.at);
  // 년월일 형식이 "월 일"로도 한 번 더 잡히므로 같은 위치 근처 중복을 지운다
  const seen = new Set<string>();
  return out.filter((x) => (seen.has(x.d) ? false : (seen.add(x.d), true))).map((x) => x.d);
}

/** 체크인·출발 레이블 뒤 날짜를 우선으로 쓴다. */
function labelledDate(text: string, label: RegExp, receivedAt: string): string | undefined {
  const m = text.match(label);
  if (!m) return undefined;
  return datesIn(text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 60), receivedAt)[0];
}

const START_LABEL = /(체크인|check-?in|출발\s*(일|일시|날짜)?|가는\s*편|departure|depart|이용\s*일|사용\s*일|투어\s*일|activity\s*date|date\s*of\s*(visit|activity)|탑승\s*일)/i;
const END_LABEL = /(체크아웃|check-?out|귀국|도착\s*(일|일시)|오는\s*편|return)/i;

function detectKind(text: string, provider?: BookingProvider): BookingKind {
  if (/항공권|탑승권|e-?ticket|flight|편명|탑승\s*수속|boarding|airline|항공편/i.test(text)) return 'flight';
  if (/체크인|체크아웃|check-?in|check-?out|숙소|호텔|hotel|객실|room|박\s*\d|\d\s*박|nights?\b/i.test(text)) return 'hotel';
  if (/렌터카|렌트카|car\s*rental|rental\s*car|픽업\s*장소/i.test(text)) return 'rental';
  if (/투어|입장권|티켓|ticket|tour|activity|체험|패스|pass\b/i.test(text)) return 'activity';
  if (/기차|열차|신칸센|jr\s*pass|rail|train|버스|bus|ferry|페리/i.test(text)) return 'transport';
  return provider?.kind ?? 'other';
}

/** 제목에서 사이트·말머리·예약 문구·번호를 걷어 내고 남은 이름. */
function titleFrom(subject: string, provider: BookingProvider | undefined, ref: string | undefined): string {
  let t = subject.replace(/^\s*((fwd?|fw|re|전달|회신)\s*[:：]\s*)+/i, '');
  t = t.replace(/\[[^\]]*\]|【[^】]*】|\([^)]*번호[^)]*\)/g, ' ');
  if (ref) t = t.split(ref).join(' ');
  for (const a of provider ? [provider.name, ...provider.aliases] : []) t = t.replace(new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ');
  t = t
    .replace(/(예약|예매|구매|결제|주문)\s*(이\s*)?(확정|확인|완료|안내|내역|접수|취소|되었습니다|됐습니다)(\s*(메일|안내|되었습니다))?/g, ' ')
    .replace(/(your\s*)?(booking|reservation|order|stay)\s*(is\s*|has\s*been\s*)?(confirm(ed|ation)|complete|cancell?ed|receipt)(\s*(at|for|in))?\b/gi, ' ')
    .replace(/(booking|reservation|order)\s*(is\s*)?(confirm(ed|ation)|complete|cancell?ed|receipt)|your\s*(booking|reservation|trip|order)|confirm(ed|ation)|cancell?ation|e-?ticket\s*receipt|itinerary/gi, ' ')
    .replace(/(예약|booking|reservation)\s*번호\s*[:：#]?/gi, ' ')
    .replace(/[-–—|:：·!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  t = redactText(t).replace(/\[(NAME|PHONE|EMAIL|CARD[^\]]*|SECRET|CVC)\]/g, '').replace(/\s+/g, ' ').trim();
  return t.slice(0, 60);
}

const KIND_LABEL: Record<BookingKind, string> = { flight: '항공권', hotel: '숙소', activity: '투어·입장권', transport: '교통', rental: '렌터카', package: '여행 상품', other: '예약' };

/** 예약 확인 메일 → 예약 정보. */
export function parseBookingEmail(input: BookingEmailInput): ParsedBookingEmail {
  const subject = (input.subject ?? '').trim();
  const bodyRaw = input.text?.trim() ? input.text : input.html ? htmlToText(input.html) : '';
  const body = bodyRaw.replace(/\r\n?/g, '\n');
  const all = `${subject}\n${body}`;
  const lines = all.split('\n').map((l) => l.trim()).filter(Boolean);
  const provider = detectBookingProvider(input.from, all);
  const base: Pick<ParsedBookingEmail, 'receivedAt'> = { receivedAt: input.receivedAt };

  if (NOT_BOOKING.test(subject) || (!provider && !BOOKING_WORDS.test(all))) {
    return { ...base, kind: 'other', status: 'confirmed', title: subject.slice(0, 60), confidence: 0, missing: ['provider', 'bookingRef', 'amount', 'date'], ignoredReason: '예약 메일로 보이지 않아요' };
  }

  // 확정 메일에도 "취소 규정·무료 취소" 안내가 있으니, 본문은 취소가 끝났다는 강한 문구만 인정한다
  const cancelled = CANCELLED.test(subject.replace(/무료\s*취소|free\s*cancell?ation/gi, '')) || STRONG_CANCEL.test(body);
  const finalStatus: BookingEmailStatus = cancelled ? 'cancelled' : PAY_LATER.test(all) ? 'pay_later' : 'confirmed';

  let ref = all.match(REF_LABEL)?.[1]?.replace(/\./g, '');
  // 카드번호처럼 긴 숫자는 예약 번호로 쓰지 않는다
  if (ref && /^\d{13,19}$/.test(ref)) ref = undefined;
  if (ref && /^\d{1,3}$/.test(ref)) ref = undefined;

  const amt =
    finalStatus === 'cancelled'
      ? (labelledAmount(lines, REFUND_LABEL) ?? labelledAmount(lines, TOTAL_LABEL))
      : finalStatus === 'pay_later'
        ? (labelledAmount(lines, DUE_LABEL) ?? labelledAmount(lines, TOTAL_LABEL))
        : labelledAmount(lines, TOTAL_LABEL);

  const kind = detectKind(all, provider);
  const upcoming = datesIn(body, input.receivedAt).filter((d) => d >= input.receivedAt.slice(0, 10)).sort();
  // 항공권은 여정 줄마다 날짜가 있으니 가장 이른 날이 출발, 가장 늦은 날이 귀국
  const startDate = kind === 'flight' && upcoming.length ? upcoming[0] : (labelledDate(all, START_LABEL, input.receivedAt) ?? upcoming[0]);
  const endDate = kind === 'flight' ? (upcoming.length > 1 ? upcoming[upcoming.length - 1] : undefined) : labelledDate(all, END_LABEL, input.receivedAt);
  const title = titleFrom(subject, provider, ref) || `${provider?.name ?? ''} ${KIND_LABEL[kind]}`.trim();

  const missing: ParsedBookingEmail['missing'] = [];
  if (!provider) missing.push('provider');
  if (!ref) missing.push('bookingRef');
  if (!amt) missing.push('amount');
  if (!startDate) missing.push('date');
  const confidence = Math.round((1 - missing.length * 0.2) * 100) / 100;

  return {
    ...base,
    providerId: provider?.id,
    providerName: provider?.name,
    kind,
    status: finalStatus,
    bookingRef: ref,
    title,
    startDate,
    endDate: endDate && startDate && endDate >= startDate ? endDate : undefined,
    amount: amt ? toMinor(amt.value, amt.currency) : undefined,
    currency: amt?.currency,
    manageUrl: provider?.manageUrl,
    confidence,
    missing,
  };
}

/** 같은 예약의 결제·취소를 이어 주는 id. 예약 번호가 없으면 없음. */
export function bookingKey(p: Pick<ParsedBookingEmail, 'providerId' | 'bookingRef'>): string | undefined {
  return p.bookingRef ? `booking:${p.providerId ?? 'unknown'}:${p.bookingRef}` : undefined;
}

const CATEGORY: Record<BookingKind, string> = { flight: '교통', hotel: '숙박', activity: '관광', transport: '교통', rental: '교통', package: '관광', other: '기타' };

/**
 * 예약 → 원장에 넣을 것.
 * - 확정(결제 끝): 결제 신호 1건 (카드 승인 알림과 같은 결제면 원장이 하나로 합친다)
 * - 후불(현장 결제): 결제 예정 금액 1건 (예산의 '예정 지출'에 들어간다)
 * - 취소: 취소 신호 1건 (같은 예약의 결제가 있으면 그 거래가 취소로 바뀐다). 환불은 사용자가 사이트에서 직접 신청한다.
 */
export function bookingToLedger(
  p: ParsedBookingEmail,
  /** 결제 예정 금액은 기준 통화로 적는다. 원 통화 최소 단위 → 기준 통화 최소 단위. 없으면 그대로. */
  toBase: (amount: number, currency: CurrencyCode) => number = (a) => a,
): { signal?: PaymentSignal; scheduled?: Omit<ScheduledPayment, 'paidAmount'> } {
  if (p.ignoredReason || p.amount == null || !p.currency) return {};
  const key = bookingKey(p);
  const merchantName = [p.providerName, p.title].filter(Boolean).join(' ').slice(0, 80) || '예약';
  if (p.status === 'pay_later') {
    return {
      scheduled: {
        id: key ? `sp-${key}` : `sp-email-${p.receivedAt}`,
        title: merchantName,
        dueDate: p.startDate ?? p.receivedAt.slice(0, 10),
        amount: toBase(p.amount, p.currency),
        linkedBookingId: key ?? null,
        linkedItineraryId: null,
      },
    };
  }
  return {
    signal: {
      source: 'email',
      kind: p.status === 'cancelled' ? 'cancel' : 'purchase',
      merchantName,
      occurredAt: p.receivedAt,
      currency: p.currency,
      amount: p.amount,
      externalTransactionId: key,
      linkedBookingId: key,
      category: CATEGORY[p.kind],
      paymentMethod: 'card',
      // 결제 신호로서의 신뢰도: 금액은 찾았으니, 예약 번호까지 있으면 높게 (사이트·날짜는 결제 판단에 덜 중요)
      parseConfidence: p.bookingRef ? 0.95 : 0.8,
    },
  };
}
