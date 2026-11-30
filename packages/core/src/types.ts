/**
 * Travel One v0.3 결제 도메인 타입.
 *
 * 금액은 모두 "최소 단위 정수"다 (JPY 0자리, KRW 0자리, USD 2자리 → 센트).
 * 기준 통화(base currency) 금액도 기준 통화의 최소 단위 정수다.
 */

export type CurrencyCode = string;

/** 결제 신호가 들어온 출처. OS별 수집 기능은 PaymentSourceAdapter로 추상화한다. */
export type PaymentSource =
  | 'notification' // Android NotificationListenerService (카드사 앱 알림)
  | 'sms' // Android 결제 문자 (정책 검토 후)
  | 'in_app' // 앱 내부 결제·예약
  | 'email' // 예약 확인 이메일 (공유/전달)
  | 'receipt' // 영수증 촬영 + 기기 내 OCR
  | 'statement' // 카드 명세서 CSV·PDF
  | 'bank_api' // 승인된 금융 데이터 API (P2)
  | 'manual'; // 사용자 수동 입력

export const PAYMENT_SOURCES: readonly PaymentSource[] = [
  'notification',
  'sms',
  'in_app',
  'email',
  'receipt',
  'statement',
  'bank_api',
  'manual',
];

export type TransactionType =
  | 'purchase' // 카드 승인 → 청구 확정으로 이어지는 일반 지출
  | 'pre_authorization' // 임시 승인 (예: 주유, 렌터카)
  | 'deposit' // 보증금 (예: 호텔)
  | 'cancellation' // 전체 매입 취소 (환불 거래)
  | 'partial_refund' // 부분 환불 (환불 거래)
  | 'currency_exchange' // 환전 (자산 이동)
  | 'cash_withdrawal' // 해외 ATM 현금 인출 (자산 이동)
  | 'transit_topup' // 교통카드 충전 (자산 이동)
  | 'fee'; // 환전·ATM 수수료 (지출)

export const ASSET_MOVEMENT_TYPES: readonly TransactionType[] = [
  'currency_exchange',
  'cash_withdrawal',
  'transit_topup',
];

export const HOLD_TYPES: readonly TransactionType[] = ['pre_authorization', 'deposit'];

export const REFUND_TYPES: readonly TransactionType[] = ['cancellation', 'partial_refund'];

export type PaymentStatus =
  | 'authorized' // 승인됨, 청구 미확정
  | 'captured' // 청구 확정
  | 'partially_refunded'
  | 'refunded'
  | 'voided' // 승인 취소 (청구 전 전체 취소)
  | 'released' // 임시 승인·보증금 해제
  | 'needs_review' // 사용자 확인 필요 (신뢰도 낮음, 중복 의심, 여행 무관 의심)
  | 'excluded'; // 사용자가 여행 무관으로 제외

export type PaymentMethod = 'card' | 'cash' | 'transit_card' | 'bank_transfer' | 'other';

/** 결제 신호가 나타내는 사건의 종류. */
export type SignalKind =
  | 'auth' // 카드 승인
  | 'purchase' // 확정된 결제 (앱 내 결제, 영수증, 수동 입력)
  | 'preauth' // 임시 승인
  | 'deposit' // 보증금
  | 'capture' // 청구 확정 (명세서/금융 API)
  | 'cancel' // 결제 취소
  | 'refund' // 부분 환불
  | 'release' // 임시 승인·보증금 해제
  | 'exchange' // 환전
  | 'withdraw' // 현금 인출
  | 'topup' // 교통카드 충전
  | 'cash_spend' // 현금 사용
  | 'transit_spend'; // 교통카드 사용

/**
 * 기기에서 정규화되고 민감정보가 제거된 결제 신호.
 * 서버로 보내는 형태도 이것이다. (원문은 기기에만 암호화 보관하고 rawRef로만 가리킨다.)
 */
export interface PaymentSignal {
  source: PaymentSource;
  kind: SignalKind;
  /** 카드사·PG 거래 번호 (있으면 중복 판단 1순위). */
  externalTransactionId?: string;
  merchantName: string;
  merchantLocation?: string;
  /** ISO 8601, 오프셋 포함 권장 (예: 2026-12-11T12:00:00+09:00). */
  occurredAt: string;
  currency: CurrencyCode;
  /** 원 통화 최소 단위 정수. 환불·취소도 양수로 준다. */
  amount: number;
  /** 1 원통화 단위 = rate 기준통화 단위 (예: 1 JPY = 9.0 KRW). 없으면 FX 제공자 값을 쓴다. */
  exchangeRate?: number;
  /** 명세서·금융 API가 알려준 확정 기준통화 금액 (최소 단위). */
  confirmedBaseAmount?: number;
  /** 카드 끝 4자리만. 전체 카드번호는 절대 받지 않는다. */
  maskedCard?: string;
  paymentMethod?: PaymentMethod;
  category?: string;
  subcategory?: string;
  linkedItineraryId?: string;
  linkedBookingId?: string;
  /** 영수증 품목 (OCR). */
  lineItems?: string[];
  shared?: boolean;
  /** 공동 경비를 실제로 결제한 멤버 (기본: 신호를 올린 사용자). */
  payerId?: string;
  /** 정기 결제(구독, 공과금)로 보이는지. */
  recurring?: boolean;
  /** 파서가 매긴 파싱 신뢰도 0~1. */
  parseConfidence?: number;
  /** 원문 해시 (동일 신호 재수신 판별). 없으면 필드로 만든다. */
  rawHash?: string;
  /** 기기에 암호화 보관된 원문의 참조 키. */
  rawRef?: string;
  /** 현지 통화 환전/충전 시 실제로 쓴 기준통화 금액. */
  baseAmountPaid?: number;
  /** 환전·ATM 수수료 (기준통화 최소 단위). */
  feeBaseAmount?: number;
  /** 교통카드 충전 재원. */
  fundedBy?: 'cash' | 'card';
  /** 사용할 지갑 id (현금/교통카드가 여러 개일 때). */
  walletId?: string;
}

/** 사용자 수정값. 원본 필드는 그대로 두고 여기에만 기록한다 (보안 요구사항: 원본과 수정 구분). */
export interface UserOverride {
  merchantName?: string;
  baseAmount?: number;
  category?: string;
  subcategory?: string;
  transactionDate?: string;
  budgetInclusion?: boolean;
  shared?: boolean;
}

export interface TransactionRevision {
  version: number;
  actor: 'system' | 'user';
  actorId?: string;
  message: string;
  at: string;
  snapshot: {
    status: PaymentStatus;
    override: UserOverride;
    deleted: boolean;
    estimatedBaseAmount: number;
    confirmedBaseAmount: number | null;
  };
}

export interface ShareSplit {
  memberId: string;
  /** 기준통화 최소 단위. */
  amount: number;
}

/** v0.3 거래 데이터 구조 (요구사항 3절 30개 필드 + 내부 관리 필드). */
export interface Transaction {
  transactionId: string;
  tripId: string;
  userId: string;
  paymentSource: PaymentSource;
  /** 병합된 모든 출처. */
  paymentSources: PaymentSource[];
  externalTransactionId: string | null;
  merchantName: string;
  merchantLocation: string | null;
  transactionDate: string;
  originalCurrency: CurrencyCode;
  originalAmount: number;
  exchangeRate: number;
  estimatedBaseAmount: number;
  confirmedBaseAmount: number | null;
  transactionFee: number;
  paymentMethod: PaymentMethod;
  maskedCardIdentifier: string | null;
  expenseCategory: string;
  expenseSubcategory: string | null;
  paymentStatus: PaymentStatus;
  transactionType: TransactionType;
  linkedItineraryId: string | null;
  linkedBookingId: string | null;
  receiptId: string | null;
  sharedExpenseFlag: boolean;
  budgetInclusionFlag: boolean;
  detectionConfidence: number;
  userModifiedFlag: boolean;
  originalDataReference: string | null;
  createdAt: string;
  updatedAt: string;

  // ── 내부 관리 필드 ──
  version: number;
  deletedAt: string | null;
  override: UserOverride;
  revisions: TransactionRevision[];
  signalIds: string[];
  /** 환불 거래면 원거래 id (transaction_link refund_of). */
  refundOf: string | null;
  /** 원거래 기준 누적 환불 (원 통화 / 기준통화). */
  refundedOriginalAmount: number;
  refundedBaseAmount: number;
  /** 확정 - 예상 차액 (환율 차이). */
  fxDifference: number;
  /** needs_review일 때 확인 후 돌아갈 상태와 사유. */
  pendingStatus: PaymentStatus | null;
  reviewReason: string | null;
  suspectedDuplicateOf: string | null;
  lineItems: string[] | null;
  payerId: string;
  splits: ShareSplit[] | null;
}

export interface CategoryBudget {
  category: string;
  limit: number;
}

export interface TripBudget {
  /** 전체 여행 예산 (기준통화 최소 단위). */
  total: number;
  /** 별도 비상금. */
  reserve: number;
  /** 카테고리별 예산. */
  categories: Record<string, number>;
  /** 일자별 예산 (YYYY-MM-DD → 금액). 지정 안 한 날은 defaultDaily. */
  daily: Record<string, number>;
  defaultDaily: number;
  /** 하루 계획 재량 지출 (일정에 없던 지출 예상치). */
  plannedDailyDiscretionary: number;
  /**
   * 예산을 어떻게 입력했는지. personal = 내 몫만, group = 일행 전체 금액.
   * total 등 나머지 값은 항상 "내 몫" 기준이다 (group이면 amount ÷ members, 내림).
   */
  entry?: BudgetEntry;
}

export interface BudgetEntry {
  mode: 'personal' | 'group';
  /** 입력한 금액 그대로 (group이면 일행 전체). */
  amount: number;
  /** 입력할 때 인원 수. */
  members: number;
}

export interface ItineraryItem {
  id: string;
  /** 여행 일차 (0부터). */
  day: number;
  title: string;
  category: string;
  estimatedCost: number;
  /** 필수 지출 여부 (향후 필수 예상 지출에 포함). 기본 true: 계획된 일정은 예상 비용에 들어간다. */
  essential?: boolean;
  isPaid: boolean;
  isUserLocked: boolean;
  /** 대체안(저렴한 선택지). */
  alternative?: ReplanOption;
  /** 업그레이드안. */
  upgrade?: ReplanOption;
  /** 대체 시 만족도 손실 (1이 기본, 클수록 바꾸기 아까움). */
  satisfactionLoss?: number;
  /** 재설계로 바뀌었으면 원래 값. */
  original?: { title: string; estimatedCost: number };
  /** 시작 시각 'HH:MM' (현지). 없으면 그날 맨 뒤에 놓인다. */
  time?: string;
  /** 어디서 (장소·주소 메모). */
  place?: string;
  /** 어떻게 가는지 (예: 지하철, 신칸센, 도보). */
  transport?: string;
}

export interface ReplanOption {
  title: string;
  estimatedCost: number;
  /** 예약 변경·추가 결제가 필요해 별도 승인 대상인지. */
  requiresBookingChange?: boolean;
}

export interface ScheduledPayment {
  id: string;
  title: string;
  dueDate: string;
  amount: number;
  paidAmount: number;
  linkedBookingId: string | null;
  linkedItineraryId: string | null;
}

export type WalletKind = 'cash' | 'transit_card';

export interface Wallet {
  id: string;
  kind: WalletKind;
  name: string;
  currency: CurrencyCode;
  /** 잔액 (원 통화 최소 단위). */
  balance: number;
  /** 잔액의 기준통화 취득 원가 (가중평균 환율 계산용). */
  costBasis: number;
}

export interface TripMember {
  id: string;
  name: string;
}

export interface Trip {
  tripId: string;
  name: string;
  baseCurrency: CurrencyCode;
  /** 여행 첫날 (현지 날짜 YYYY-MM-DD). */
  startDate: string;
  days: number;
  /** 현지 시간대 UTC 오프셋 (분). 도쿄 = 540. */
  utcOffsetMinutes: number;
  /** 방문국 통화. */
  localCurrencies: CurrencyCode[];
  members: TripMember[];
  /** 카드 해외 결제 수수료율 (예: 0.0125). 카드 끝 4자리 → 수수료율, 기본값은 'default'. */
  foreignFeeRates: Record<string, number>;
  /**
   * 들르는 도시 순서 (첫 도시 → 경유지 …). 없으면 예전 여행 (도시 구분 없음).
   * startDay는 그 도시에 도착하는 일차 (0부터), nights는 그 도시에서 자는 밤 수.
   */
  stops?: TripStop[];
}

export interface TripStop {
  id: string;
  /** DESTINATIONS의 code. */
  country: string;
  city: string;
  startDay: number;
  nights: number;
  utcOffsetMinutes: number;
}

export type ConsentSettings = Record<PaymentSource, boolean>;

export interface PrivacySettings {
  consents: ConsentSettings;
  /** 원본 신호 보존 기간 (일). */
  rawRetentionDays: number;
  /** 동행자에게 공유할 범위. */
  shareScope: 'shared_only' | 'all' | 'none';
}

export type IngestAction =
  | 'created'
  | 'merged'
  | 'updated'
  | 'needs_review'
  | 'voided'
  | 'refunded'
  | 'released'
  | 'asset_movement'
  | 'dropped_duplicate_signal'
  | 'ignored_no_consent'
  | 'deferred'
  | 'no_match'
  | 'insufficient_balance'
  | 'rejected';

export interface IngestResult {
  action: IngestAction;
  transaction?: Transaction;
  /** 환불 등으로 새로 생긴 거래. */
  created?: Transaction;
  score?: number;
  reason?: string;
}
