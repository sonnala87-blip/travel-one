/**
 * 업그레이드 추천 기준: 남을 것으로 보이는 금액의 몇 %까지 제안할지 (기본 70%).
 * 일정 재설계 '업그레이드형'과 일정 화면 '남은 예산 제안'이 같은 값을 쓴다. 이 휴대폰에 저장한다.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useApp } from './store';

const KEY = 'travel-one/upgrade-share/v1';
export const SHARE_STEPS = [30, 40, 50, 60, 70, 80, 90, 100];
let cached: number | null = null;
const subs = new Set<(v: number) => void>();

export function useUpgradeShare(): [number, (pct: number) => void] {
  const { replanner } = useApp();
  const [pct, setPct] = useState(cached ?? Math.round(replanner.upgradeShare * 100));
  useEffect(() => {
    const on = (v: number) => setPct(v);
    subs.add(on);
    if (cached == null)
      AsyncStorage.getItem(KEY)
        .then((v) => {
          const n = Number(v);
          if (v && SHARE_STEPS.includes(n)) (cached = n, subs.forEach((f) => f(n)));
        })
        .catch(() => {});
    return () => void subs.delete(on);
  }, []);
  useEffect(() => {
    replanner.upgradeShare = pct / 100;
  }, [pct, replanner]);
  const set = (v: number) => {
    cached = v;
    replanner.upgradeShare = v / 100;
    subs.forEach((f) => f(v));
    AsyncStorage.setItem(KEY, String(v)).catch(() => {});
  };
  return [pct, set];
}
