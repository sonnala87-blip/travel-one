/**
 * 안드로이드 카드 결제 알림 읽기 (네이티브 모듈). iOS·웹에는 없다 (다른 앱 알림을 읽을 수 없음).
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

export interface PaymentNotification {
  id: string;
  packageName: string;
  appLabel: string;
  title: string;
  text: string;
  /** epoch ms */
  postedAt: number;
}

export interface CandidateApp {
  packageName: string;
  label: string;
  count: number;
  lastSeen?: number;
}

interface NativeModule {
  isPermissionGranted(): boolean;
  openPermissionSettings(): void;
  getAllowedPackages(): string[];
  setAllowedPackages(p: string[]): void;
  getCandidates(): CandidateApp[];
  drain(): PaymentNotification[];
  clearAll(): void;
  addListener(event: 'onPayment', fn: (n: PaymentNotification) => void): EventSubscription;
  addListener(event: 'onCandidate', fn: (c: { packageName: string; label: string }) => void): EventSubscription;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModule>('PaymentNotifications') : null;

/** 이 기기에서 알림 읽기를 쓸 수 있는지 (안드로이드 + 네이티브 빌드). Expo Go·웹·iOS는 false. */
export const isSupported = !!native;

export const PaymentNotifications = {
  isPermissionGranted: () => native?.isPermissionGranted() ?? false,
  openPermissionSettings: () => native?.openPermissionSettings(),
  getAllowedPackages: () => native?.getAllowedPackages() ?? [],
  setAllowedPackages: (p: string[]) => native?.setAllowedPackages(p),
  getCandidates: () => native?.getCandidates() ?? [],
  drain: () => native?.drain() ?? [],
  clearAll: () => native?.clearAll(),
  onPayment: (fn: (n: PaymentNotification) => void) => native?.addListener('onPayment', fn) ?? { remove() {} },
  onCandidate: (fn: (c: { packageName: string; label: string }) => void) => native?.addListener('onCandidate', fn) ?? { remove() {} },
};
