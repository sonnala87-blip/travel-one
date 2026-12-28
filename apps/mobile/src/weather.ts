/**
 * 실시간 날씨 (Open-Meteo, 키 없음). 도시 좌표는 예시 데이터에 있으면 그걸, 없으면 이름으로 찾는다.
 * 같은 도시는 30분 동안 다시 받지 않는다 (기기에 저장해 앱을 다시 열어도 바로 보임).
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cityInfoFor, forecastUrl, geocodeUrl, parseForecast, parseGeocode, type LiveWeather } from '@travel-one/core';

const KEY = 'travel-one/weather/v1/';
const FRESH_MS = 30 * 60 * 1000;
const mem = new Map<string, LiveWeather>();

async function getJson(url: string): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function coordsFor(country: string, city: string): Promise<{ lat: number; lng: number } | null> {
  const info = cityInfoFor(country, city);
  if (info.airport !== 'XXX') return info.center;
  return parseGeocode(await getJson(geocodeUrl(city, /^[A-Z]{2}$/.test(country) ? country : undefined)));
}

export async function loadWeather(country: string, city: string, force = false): Promise<LiveWeather | null> {
  const k = `${country}:${city}`;
  const fresh = (w?: LiveWeather | null) => !!w && Date.now() - Date.parse(w.fetchedAt) < FRESH_MS;
  if (!force && fresh(mem.get(k))) return mem.get(k)!;
  if (!force) {
    try {
      const saved = JSON.parse((await AsyncStorage.getItem(KEY + k)) ?? 'null') as LiveWeather | null;
      if (fresh(saved)) {
        mem.set(k, saved!);
        return saved;
      }
    } catch {
      /* 저장된 값이 없거나 깨졌으면 새로 받는다 */
    }
  }
  const at = await coordsFor(country, city);
  if (!at) return null;
  const w = parseForecast(await getJson(forecastUrl(at)));
  if (w) {
    mem.set(k, w);
    AsyncStorage.setItem(KEY + k, JSON.stringify(w)).catch(() => {});
  }
  return w;
}

export type WeatherState = {
  status: 'idle' | 'loading' | 'ok' | 'error';
  data: LiveWeather | null;
  reload: () => void;
  /** 못 받은 이유 (화면 안내용): 인터넷이 없음 · 날씨 서버 문제 · 도시를 못 찾음. */
  reason?: 'offline' | 'server' | 'city';
};

/** 못 받은 이유 가늠: fetch가 던진 TypeError·중단은 연결 문제, HTTP 오류는 서버 문제. */
function reasonOf(e: unknown): 'offline' | 'server' {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /HTTP \d/.test(m) ? 'server' : 'offline';
}

export function useLiveWeather(country?: string, city?: string): WeatherState {
  const [data, setData] = useState<LiveWeather | null>(null);
  const [status, setStatus] = useState<WeatherState['status']>('idle');
  const [n, setN] = useState(0);
  const [reason, setReason] = useState<WeatherState['reason']>();
  useEffect(() => {
    if (!country || !city) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setStatus('loading');
    // 못 받으면 4초 뒤 한 번 더 자동으로 (그래도 안 되면 이유를 보여 주고 눌러서 다시)
    const attempt = (left: number) =>
      loadWeather(country, city, n > 0 || left < 1)
        .then((w) => {
          if (!alive) return;
          setData(w);
          setStatus(w ? 'ok' : 'error');
          setReason(w ? undefined : 'city');
        })
        .catch((e) => {
          if (!alive) return;
          if (left > 0) retry = setTimeout(() => attempt(left - 1), 4000);
          else {
            setStatus('error');
            setReason(reasonOf(e));
          }
        });
    attempt(1);
    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
    };
  }, [country, city, n]);
  return { status, data, reason, reload: () => setN((x) => x + 1) };
}
