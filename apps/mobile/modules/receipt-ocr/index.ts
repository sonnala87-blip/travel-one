/**
 * 영수증 글자 읽기 (안드로이드 네이티브 모듈, Google ML Kit, 기기 안에서만 처리).
 * iOS·웹·Expo Go에는 없다 → isSupported false, 사진만 저장하고 직접 적는다.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

interface NativeModule {
  recognize(uri: string, script: 'ko' | 'ja' | 'zh'): Promise<string[]>;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModule>('ReceiptOcr') : null;

export const isSupported = !!native;

/** 사진 속 글자를 줄 단위로. script는 영수증 글자 종류 (일본 여행이면 'ja'). */
export async function recognizeReceipt(uri: string, script: 'ko' | 'ja' | 'zh' = 'ko'): Promise<string[]> {
  if (!native) return [];
  return native.recognize(uri, script);
}
