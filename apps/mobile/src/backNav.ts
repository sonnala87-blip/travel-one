/**
 * 뒤로 가기 한곳에서 처리: 화면 위 뒤로 버튼, 안드로이드 뒤로 버튼·제스처, 웹(브라우저) 뒤로 가기.
 *
 * 순서: 열려 있는 창(장소 상세 등)이 등록한 처리 → 내비게이션 뒤로 (스택 화면 닫기, 탭은 이전 탭).
 * '앱이 여행 짜 주기'의 단계(항공 → 호텔 → 코스)는 화면 쪽 beforeRemove가 한 단계씩 되돌린다.
 * 더 돌아갈 곳이 없으면 false: 안드로이드는 앱을 내리고, 웹은 원래 브라우저 뒤로 가기를 한다.
 */
import { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';
import type { NavigationContainerRef } from '@react-navigation/native';

type Handler = () => boolean;
const handlers: Handler[] = [];

/** 창이 열려 있는 동안 뒤로 가기를 가로챈다 (마지막에 등록한 것이 먼저). */
export function useBackHandler(active: boolean, onBack: () => void) {
  useEffect(() => {
    if (!active) return;
    const h: Handler = () => {
      onBack();
      return true;
    };
    handlers.push(h);
    return () => {
      const i = handlers.lastIndexOf(h);
      if (i >= 0) handlers.splice(i, 1);
    };
  }, [active, onBack]);
}

/** 앱 안에서 한 단계 뒤로. 처리했으면 true. */
export function goBackInApp(nav: NavigationContainerRef<ReactNavigation.RootParamList> | null): boolean {
  for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]()) return true;
  if (nav?.isReady() && nav.canGoBack()) {
    nav.goBack();
    return true;
  }
  return false;
}

/** 안드로이드 뒤로 버튼과 브라우저 뒤로 가기를 앱 안 뒤로 가기에 연결한다. */
export function installSystemBack(getNav: () => NavigationContainerRef<ReactNavigation.RootParamList> | null): () => void {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !window.history?.pushState) return () => {};
    // 지킴용 기록을 하나 쌓아 두고, 브라우저 뒤로 가기가 오면 앱 안에서 한 단계 뒤로 간 뒤 다시 쌓는다
    const mark = { travelOneBack: true };
    try {
      window.history.pushState(mark, '');
    } catch {
      return () => {};
    }
    const onPop = () => {
      if (goBackInApp(getNav())) {
        try {
          window.history.pushState(mark, '');
        } catch {
          /* 무시 */
        }
      } else {
        window.history.back();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }
  const sub = BackHandler.addEventListener('hardwareBackPress', () => goBackInApp(getNav()));
  return () => sub.remove();
}
