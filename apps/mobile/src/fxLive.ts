/**
 * 실시간 환율 (Frankfurter: 유럽중앙은행 기준 환율, 키 없음, 하루 1번 갱신).
 * 앱을 열 때 기기에 저장한 값을 먼저 쓰고, 6시간이 지났으면 새로 받는다.
 * 대만 달러·베트남 동처럼 목록에 없는 통화는 예시 환율을 그대로 쓴다.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseFrankfurterKrw, setLiveKrwRates } from '@travel-one/core';

const KEY = 'travel-one/fx/v1';
const URL = 'https://api.frankfurter.dev/v1/latest?base=KRW';
const FRESH_MS = 6 * 60 * 60 * 1000;

type Saved = { rates: Record<string, number>; asOf: string; fetchedAt: string };

export async function loadLiveFx(): Promise<void> {
  let saved: Saved | null = null;
  try {
    saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Saved | null;
    if (saved?.rates) setLiveKrwRates(saved.rates, saved.asOf);
  } catch {
    /* 저장된 값이 깨졌으면 새로 받는다 */
  }
  if (saved && Date.now() - Date.parse(saved.fetchedAt) < FRESH_MS) return;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(URL, { signal: ctl.signal });
    if (!r.ok) return;
    const p = parseFrankfurterKrw(await r.json());
    if (!p) return;
    setLiveKrwRates(p.rates, p.asOf);
    AsyncStorage.setItem(KEY, JSON.stringify({ rates: p.rates, asOf: p.asOf, fetchedAt: new Date().toISOString() })).catch(() => {});
  } catch {
    /* 인터넷이 없으면 저장된 값이나 예시 환율로 계속 쓴다 */
  } finally {
    clearTimeout(t);
  }
}
