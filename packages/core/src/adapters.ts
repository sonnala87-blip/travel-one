/**
 * 7절 OS별 구현: 수집 기능을 PaymentSourceAdapter 하나의 인터페이스로 추상화한다.
 *
 * - Android: NotificationListenerService(사용자 동의 + 카드사 앱 화이트리스트) 우선.
 *   SMS는 Google Play 정책 검토 전까지 비활성.
 * - iOS: 타 앱 알림·문자 직접 접근을 전제로 하지 않는다. 앱 내 결제, 영수증, 이메일 공유, 명세서 파일만.
 * - 실제 금융 데이터 API는 정책·제휴 검증 후 (P2).
 *
 * 네이티브 모듈(Kotlin/Swift)은 React Native 브리지로 이 인터페이스를 구현한다.
 */

import type { PaymentSignal, PaymentSource } from './types.js';

export type Platform = 'android' | 'ios' | 'web' | 'server';

export type ConsentResult = 'granted' | 'denied' | 'unavailable';

export type SignalListener = (signal: PaymentSignal) => void;

export interface PaymentSourceAdapter {
  readonly sourceType: PaymentSource;
  isAvailable(platform: Platform): boolean;
  requestPermission(): Promise<ConsentResult>;
  start(listener: SignalListener): void;
  stop(): void;
  /** 권한 철회: 수집 중단 + 기기 내 원문 삭제. */
  revoke(): Promise<void>;
}

/** 출처 × 플랫폼 지원 표 (설계 문서 2.3). */
export const SOURCE_AVAILABILITY: Record<PaymentSource, Record<Platform, boolean>> = {
  notification: { android: true, ios: false, web: false, server: false },
  // Google Play SMS 권한 정책 검토 전까지 기본 비활성. 공유하기로 수동 전달만 허용.
  sms: { android: false, ios: false, web: false, server: false },
  in_app: { android: true, ios: true, web: true, server: true },
  email: { android: true, ios: true, web: true, server: true },
  receipt: { android: true, ios: true, web: false, server: false },
  statement: { android: true, ios: true, web: true, server: true },
  // 공식 제휴·인가 확인 후 활성화.
  bank_api: { android: false, ios: false, web: false, server: false },
  manual: { android: true, ios: true, web: true, server: true },
};

export function isSourceAvailable(source: PaymentSource, platform: Platform): boolean {
  return SOURCE_AVAILABILITY[source][platform];
}

/**
 * 가상 결제 이벤트 생성기. 초기 프로토타입은 실제 금융 데이터 대신 이것으로 검증한다.
 * 같은 도메인 코드(TripLedger)를 그대로 쓴다.
 */
export class SimulatedAdapter implements PaymentSourceAdapter {
  private listener: SignalListener | null = null;
  private revoked = false;

  constructor(readonly sourceType: PaymentSource = 'notification') {}

  isAvailable(): boolean {
    return true;
  }

  async requestPermission(): Promise<ConsentResult> {
    this.revoked = false;
    return 'granted';
  }

  start(listener: SignalListener): void {
    this.listener = listener;
  }

  stop(): void {
    this.listener = null;
  }

  async revoke(): Promise<void> {
    this.revoked = true;
    this.stop();
  }

  /** 가상 이벤트 발생. 권한이 없거나 중지되면 버려진다. */
  emit(signal: Omit<PaymentSignal, 'source'> & { source?: PaymentSource }): boolean {
    if (!this.listener || this.revoked) return false;
    this.listener({ ...signal, source: signal.source ?? this.sourceType } as PaymentSignal);
    return true;
  }
}
