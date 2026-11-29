/** 7.1 정규화: 가맹점 비교 키, 문자열 유사도, 카테고리 자동 분류, 거래 유형 판별. */

const CORP_SUFFIX = /(주식회사|\(주\)|株式会社|有限会社|\bINC\b\.?|\bCO\b\.?,?|\bLTD\b\.?|\bLLC\b\.?|\bCORP\b\.?)/gi;
const PG_PREFIX = /^(PAYPAL\s*\*|SQ\s*\*|SP\s*\*|TST\*\s*)/i;

export function merchantKey(name: string | null | undefined): string {
  return String(name ?? '')
    .trim()
    .replace(PG_PREFIX, '')
    .replace(CORP_SUFFIX, '')
    .replace(/[\s.,·\-_'"()[\]]+/g, '')
    .toLowerCase();
}

/** Jaro-Winkler 유사도 (0~1). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const A = [...a];
  const B = [...b];
  const range = Math.max(0, Math.floor(Math.max(A.length, B.length) / 2) - 1);
  const aM = new Array<boolean>(A.length).fill(false);
  const bM = new Array<boolean>(B.length).fill(false);
  let matches = 0;
  for (let i = 0; i < A.length; i++) {
    const lo = Math.max(0, i - range);
    const hi = Math.min(i + range + 1, B.length);
    for (let j = lo; j < hi; j++) {
      if (bM[j] || A[i] !== B[j]) continue;
      aM[i] = bM[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < A.length; i++) {
    if (!aM[i]) continue;
    while (!bM[k]) k++;
    if (A[i] !== B[k]) t++;
    k++;
  }
  const m = matches;
  const jaro = (m / A.length + m / B.length + (m - t / 2) / m) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, A.length, B.length); i++) {
    if (A[i] === B[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** 정규화한 가맹점명 유사도. 한쪽이 다른 쪽을 포함하면(지점명 차이) 0.9로 본다. */
export function merchantSimilarity(a: string, b: string): number {
  const x = merchantKey(a);
  const y = merchantKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return Math.max(0.9, jaroWinkler(x, y));
  return jaroWinkler(x, y);
}

export const DEFAULT_CATEGORIES = ['식비', '교통', '숙박', '관광', '쇼핑', '수수료', '기타'] as const;

const CATEGORY_RULES: Array<[RegExp, string]> = [
  [/수수료|ATM|fee/i, '수수료'],
  [/호텔|료칸|숙박|게스트하우스|hostel|hotel|inn|airbnb/i, '숙박'],
  [/교통|JR|지하철|메트로|리무진|택시|항공|열차|버스|승차|suica|pasmo|taxi|uber|metro|rail|air/i, '교통'],
  [/입장|타워|팀랩|전망|박물관|미술관|온천|투어|museum|ticket/i, '관광'],
  [/면세|백화점|돈키호테|쇼핑|아울렛|duty ?free|mall/i, '쇼핑'],
  [/라멘|스시|초밥|카페|커피|세븐|로손|패밀리마트|이자카야|식당|저녁|점심|아침|레스토랑|규동|야키니쿠|베이커리|cafe|coffee|restaurant|bar|7-?eleven|lawson|familymart/i, '식비'],
];

export interface CategoryRule {
  pattern: RegExp;
  category: string;
}

/** 결제 내역 자동 카테고리 분류. 사용자 지정 규칙이 기본 규칙보다 먼저 적용된다. */
export function classifyCategory(merchant: string, customRules: CategoryRule[] = []): string {
  for (const r of customRules) if (r.pattern.test(merchant)) return r.category;
  for (const [re, cat] of CATEGORY_RULES) if (re.test(merchant)) return cat;
  return '기타';
}

/** 알림/문자 본문 키워드로 신호 종류를 판별한다. */
export function detectKindFromText(text: string): 'auth' | 'cancel' | 'refund' | 'capture' | 'withdraw' | 'exchange' | 'topup' | 'preauth' {
  if (/승인\s*취소|결제\s*취소|취소/.test(text)) return 'cancel';
  if (/환불/.test(text)) return 'refund';
  if (/임시\s*승인|가승인|pre-?auth/i.test(text)) return 'preauth';
  if (/매입|청구\s*확정/.test(text)) return 'capture';
  if (/ATM|현금\s*인출|출금/i.test(text)) return 'withdraw';
  if (/환전/.test(text)) return 'exchange';
  if (/충전/.test(text)) return 'topup';
  return 'auth';
}
