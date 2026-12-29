/**
 * 길찾기 열기. 해외는 Google 지도, 국내는 네이버 지도·카카오맵
 * (Google 지도는 국내 도보·자동차 길찾기가 아직 안 된다).
 */
import { Linking } from 'react-native';
import { directionsUrl, type Travel } from '@travel-one/core';

export interface NavPoint {
  lat: number;
  lng: number;
  name: string;
}
type Mode = Travel['mode'];

/** 좌표가 국내인지 (대마도·규슈는 뺀다). */
export function inKorea(p: { lat: number; lng: number }): boolean {
  if (p.lat < 33 || p.lat > 38.7 || p.lng < 124.5 || p.lng > 131) return false;
  return !(p.lat < 34.8 && p.lng > 129.1);
}

const q = encodeURIComponent;
export function naverUrl(from: NavPoint, to: NavPoint, mode: Mode): string {
  const kind = mode === '도보' ? 'walk' : mode === '택시' ? 'car' : 'public';
  return `nmap://route/${kind}?slat=${from.lat}&slng=${from.lng}&sname=${q(from.name)}&dlat=${to.lat}&dlng=${to.lng}&dname=${q(to.name)}&appname=com.travelone.app`;
}
export function kakaoUrl(from: NavPoint, to: NavPoint, mode: Mode): string {
  const by = mode === '도보' ? 'FOOT' : mode === '택시' ? 'CAR' : 'PUBLICTRANSIT';
  return `kakaomap://route?sp=${from.lat},${from.lng}&ep=${to.lat},${to.lng}&by=${by}`;
}

const openFirst = async (urls: string[]) => {
  for (const u of urls) {
    try {
      await Linking.openURL(u);
      return;
    } catch {
      /* 앱이 없으면 다음 주소로 */
    }
  }
};

export const openGoogle = (from: NavPoint, to: NavPoint, mode: Mode) => openFirst([directionsUrl(from, to, mode)]);
/** 앱이 없으면 설치 화면으로. */
export const openNaver = (from: NavPoint, to: NavPoint, mode: Mode) => openFirst([naverUrl(from, to, mode), 'market://details?id=com.nhn.android.nmap', 'https://map.naver.com/']);
/** 앱이 없으면 카카오맵 웹에서 도착지 길찾기로. */
export const openKakao = (from: NavPoint, to: NavPoint, mode: Mode) => openFirst([kakaoUrl(from, to, mode), `https://map.kakao.com/link/to/${q(to.name.replace(/,/g, ' '))},${to.lat},${to.lng}`]);
