/**
 * 홈 추천 (여행지·숙박·패키지·체험). 광고·제휴 상품이 들어올 자리다.
 *
 * - 지금은 예시 데이터(SAMPLE_OFFERS)만 있고, 실제 광고·제휴 연결은 나중에 RecommendationProvider로 붙인다.
 * - 추천은 휴대폰 안에서 여행지(나라·도시)만 보고 고른다. 결제 내역·동행자 등 개인 정보는 광고 쪽에 보내지 않는다.
 * - 앱은 예약·결제를 하지 않는다. 실제 상품은 광고주 사이트로 안내만 한다.
 */
import type { Trip } from './types.js';

export type OfferKind = 'destination' | 'stay' | 'package' | 'activity';

export interface Offer {
  id: string;
  kind: OfferKind;
  title: string;
  subtitle: string;
  /** DESTINATIONS의 code. */
  country: string;
  city?: string;
  /** 1인 기준 최저가 (원). 없으면 가격 미표시. */
  priceFrom?: number;
  /** 숙박·패키지 박 수. */
  nights?: number;
  /** 광고·제휴 상품이면 광고주 이름. 예시 데이터는 '예시'. */
  sponsor: string;
  /** 광고인지 (화면에 '광고'로 표시해야 한다). */
  sponsored: boolean;
  emoji: string;
  /** 일정에 넣을 때 카테고리. */
  category: string;
}

const O = (o: Omit<Offer, 'sponsor' | 'sponsored'>): Offer => ({ ...o, sponsor: '예시', sponsored: true });

/** 예시 추천 상품 (실제 상품·가격 아님). */
export const SAMPLE_OFFERS: Offer[] = [
  O({ id: 'jp-osaka-pkg', kind: 'package', title: '오사카 3박 자유여행 패키지', subtitle: '왕복 항공 + 난바 호텔 3박', country: 'JP', city: '오사카', priceFrom: 590_000, nights: 3, emoji: '🏯', category: '숙박' }),
  O({ id: 'jp-tokyo-stay', kind: 'stay', title: '도쿄 신주쿠역 근처 비즈니스 호텔', subtitle: '역 도보 5분 · 조식 포함', country: 'JP', city: '도쿄', priceFrom: 120_000, nights: 1, emoji: '🏨', category: '숙박' }),
  O({ id: 'jp-kyoto-act', kind: 'activity', title: '교토 기모노 입고 골목 산책', subtitle: '반나절 · 사진 촬영 포함', country: 'JP', city: '교토', priceFrom: 45_000, emoji: '👘', category: '관광' }),
  O({ id: 'jp-fukuoka-dest', kind: 'destination', title: '주말에 가볍게, 후쿠오카', subtitle: '비행 1시간 · 먹거리 여행', country: 'JP', city: '후쿠오카', priceFrom: 290_000, emoji: '🍜', category: '기타' }),
  O({ id: 'jp-hakone-stay', kind: 'stay', title: '하코네 온천 료칸 1박', subtitle: '가이세키 저녁 · 노천탕', country: 'JP', city: '하코네', priceFrom: 260_000, nights: 1, emoji: '♨️', category: '숙박' }),
  O({ id: 'vn-danang-pkg', kind: 'package', title: '다낭 4박 리조트 패키지', subtitle: '왕복 항공 + 바닷가 리조트 + 공항 픽업', country: 'VN', city: '다낭', priceFrom: 690_000, nights: 4, emoji: '🏖️', category: '숙박' }),
  O({ id: 'vn-hoian-act', kind: 'activity', title: '호이안 야경 바구니배 투어', subtitle: '저녁 2시간 · 등불 띄우기', country: 'VN', city: '호이안', priceFrom: 25_000, emoji: '🏮', category: '관광' }),
  O({ id: 'th-bangkok-stay', kind: 'stay', title: '방콕 강변 호텔', subtitle: '루프톱 수영장 · 선착장 도보', country: 'TH', city: '방콕', priceFrom: 95_000, nights: 1, emoji: '🌇', category: '숙박' }),
  O({ id: 'tw-taipei-act', kind: 'activity', title: '지우펀·스펀 반나절 투어', subtitle: '타이베이 출발 · 풍등 날리기', country: 'TW', city: '타이베이', priceFrom: 38_000, emoji: '🏮', category: '관광' }),
  O({ id: 'tw-dest', kind: 'destination', title: '대만, 야시장 먹방 3박 4일', subtitle: '타이베이 + 지우펀', country: 'TW', city: '타이베이', priceFrom: 450_000, emoji: '🧋', category: '기타' }),
  O({ id: 'fr-paris-stay', kind: 'stay', title: '파리 마레 지구 부티크 호텔', subtitle: '지하철역 1분 · 조용한 골목', country: 'FR', city: '파리', priceFrom: 240_000, nights: 1, emoji: '🗼', category: '숙박' }),
  O({ id: 'it-rome-act', kind: 'activity', title: '로마 바티칸 박물관 가이드 투어', subtitle: '한국어 가이드 · 3시간', country: 'IT', city: '로마', priceFrom: 70_000, emoji: '🏛️', category: '관광' }),
  O({ id: 'ch-pkg', kind: 'package', title: '스위스 알프스 5박 기차 여행', subtitle: '취리히 → 인터라켄 → 체르마트', country: 'CH', priceFrom: 2_400_000, nights: 5, emoji: '🏔️', category: '교통' }),
  O({ id: 'gu-pkg', kind: 'package', title: '괌 3박 가족 리조트', subtitle: '워터파크 포함 · 아이 동반', country: 'GU', city: '괌', priceFrom: 820_000, nights: 3, emoji: '🌴', category: '숙박' }),
  O({ id: 'kr-jeju-stay', kind: 'stay', title: '제주 바다 앞 독채 펜션', subtitle: '애월 · 바비큐 가능', country: 'KR', city: '제주', priceFrom: 160_000, nights: 1, emoji: '🌊', category: '숙박' }),
  O({ id: 'kr-busan-act', kind: 'activity', title: '부산 해운대 요트 투어', subtitle: '1시간 · 야경 코스', country: 'KR', city: '부산', priceFrom: 35_000, emoji: '⛵', category: '관광' }),
  O({ id: 'sg-dest', kind: 'destination', title: '싱가포르 3박, 도심 야경 여행', subtitle: '가든스 바이 더 베이 · 마리나', country: 'SG', city: '싱가포르', priceFrom: 780_000, emoji: '🌃', category: '기타' }),
];

export interface RecommendationProvider {
  /** 여행지 정보만 받는다 (개인 정보 없음). */
  offers(ctx: { countries: string[]; cities: string[] }): Offer[];
}

export class SampleRecommendationProvider implements RecommendationProvider {
  constructor(private readonly list: Offer[] = SAMPLE_OFFERS) {}
  offers(): Offer[] {
    return this.list;
  }
}

export interface Recommendation extends Offer {
  /** 왜 추천했는지. */
  reason: string;
}

/** 여행지에 맞는 추천: 같은 도시 → 같은 나라 → 다른 여행지 아이디어 순. */
export function recommend(trip: Pick<Trip, 'stops' | 'localCurrencies'> | null, opts: { provider?: RecommendationProvider; countries?: string[]; limit?: number } = {}): Recommendation[] {
  const cities = (trip?.stops ?? []).map((s) => s.city);
  const countries = [...new Set([...(trip?.stops ?? []).map((s) => s.country), ...(opts.countries ?? [])])];
  const provider = opts.provider ?? new SampleRecommendationProvider();
  const scored = provider.offers({ countries, cities }).map((o, i) => {
    const sameCity = !!o.city && cities.includes(o.city);
    const sameCountry = countries.includes(o.country);
    const score = sameCity ? 3 : sameCountry ? 2 : o.kind === 'destination' || o.kind === 'package' ? 1 : 0;
    const reason = sameCity ? `${o.city} 일정에 맞춰` : sameCountry ? '이번 여행지 근처' : '다음 여행 아이디어';
    return { o: { ...o, reason }, score, i };
  });
  return scored
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, opts.limit ?? 6)
    .map((x) => x.o);
}
