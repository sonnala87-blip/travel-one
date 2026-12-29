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
  /** 좌표를 모르면 이 이름으로 찾는다. */
  query?: string;
}

/** 상세 대상 → 길찾기 도착지 (위치를 모르면 이름으로). */
export const navTo = (t: { stop: { lat: number; lng: number; name: string; area?: string }; city: string; guess?: boolean }): NavPoint => ({ lat: t.stop.lat, lng: t.stop.lng, name: t.stop.name, ...(t.guess ? { query: `${t.stop.area && t.stop.area !== t.city ? t.stop.area : t.stop.name} ${t.city}`.trim() } : {}) });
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

export const openGoogle = (from: NavPoint, to: NavPoint, mode: Mode) => openFirst([directionsUrl(from.query ?? from, to.query ?? to, mode)]);
/** 앱이 없으면 설치 화면으로. */
export const openNaver = (from: NavPoint, to: NavPoint, mode: Mode) => openFirst([to.query ? `nmap://search?query=${q(to.query)}&appname=com.travelone.app` : naverUrl(from, to, mode), 'market://details?id=com.nhn.android.nmap', 'https://map.naver.com/']);
/** 앱이 없으면 카카오맵 웹에서 도착지 길찾기로. */
export const openKakao = (from: NavPoint, to: NavPoint, mode: Mode) => openFirst(to.query ? [`kakaomap://search?q=${q(to.query)}&p=${to.lat},${to.lng}`, `https://map.kakao.com/link/search/${q(to.query)}`] : [kakaoUrl(from, to, mode), `https://map.kakao.com/link/to/${q(to.name.replace(/,/g, ' '))},${to.lat},${to.lng}`]);
