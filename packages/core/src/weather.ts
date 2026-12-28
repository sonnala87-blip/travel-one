/**
 * 실시간 날씨: Open-Meteo(키 없이 쓰는 무료 예보 API) 응답을 앱에서 쓰기 좋게 바꾼다.
 * 예보는 오늘부터 16일까지만 있다. 그보다 먼 여행은 '이맘때 날씨' 메모를 그대로 쓴다.
 */
export interface WeatherDay {
  date: string;
  max: number;
  min: number;
  code: number;
  /** 비 올 확률 (%), 모르면 undefined. */
  rain?: number;
}

export interface LiveWeather {
  /** 지금 기온 (°C). */
  temp: number;
  code: number;
  /** 받은 시각 (ISO). */
  fetchedAt: string;
  days: WeatherDay[];
}

export const FORECAST_DAYS = 16;

export function forecastUrl(p: { lat: number; lng: number }): string {
  const q = new URLSearchParams({
    latitude: p.lat.toFixed(4),
    longitude: p.lng.toFixed(4),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
  });
  return `https://api.open-meteo.com/v1/forecast?${q.toString()}`;
}

/** 도시 이름으로 좌표 찾기 (목록에 없는 도시). */
export function geocodeUrl(city: string, countryCode?: string): string {
  const q = new URLSearchParams({ name: city, count: '1', language: 'ko', format: 'json' });
  if (countryCode) q.set('countryCode', countryCode);
  return `https://geocoding-api.open-meteo.com/v1/search?${q.toString()}`;
}

export function parseGeocode(json: unknown): { lat: number; lng: number } | null {
  const r = (json as { results?: Array<{ latitude?: number; longitude?: number }> })?.results?.[0];
  return r && typeof r.latitude === 'number' && typeof r.longitude === 'number' ? { lat: r.latitude, lng: r.longitude } : null;
}

export function parseForecast(json: unknown, now = new Date().toISOString()): LiveWeather | null {
  const j = json as {
    current?: { temperature_2m?: number; weather_code?: number };
    daily?: { time?: string[]; weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: Array<number | null> };
  };
  const d = j?.daily;
  if (!j?.current || typeof j.current.temperature_2m !== 'number' || !d?.time?.length) return null;
  const days: WeatherDay[] = d.time.map((date, i) => {
    const rain = d.precipitation_probability_max?.[i];
    return { date, max: Math.round(d.temperature_2m_max?.[i] ?? NaN), min: Math.round(d.temperature_2m_min?.[i] ?? NaN), code: d.weather_code?.[i] ?? 0, ...(typeof rain === 'number' ? { rain } : {}) };
  });
  return { temp: Math.round(j.current.temperature_2m), code: j.current.weather_code ?? 0, fetchedAt: now, days: days.filter((x) => Number.isFinite(x.max) && Number.isFinite(x.min)) };
}

/** WMO 날씨 코드 → 이모지와 한국어. */
export function weatherLabel(code: number): { emoji: string; text: string } {
  if (code === 0) return { emoji: '☀️', text: '맑음' };
  if (code <= 2) return { emoji: '🌤️', text: '구름 조금' };
  if (code === 3) return { emoji: '☁️', text: '흐림' };
  if (code === 45 || code === 48) return { emoji: '🌫️', text: '안개' };
  if (code >= 51 && code <= 57) return { emoji: '🌦️', text: '이슬비' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { emoji: '🌧️', text: '비' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { emoji: '🌨️', text: '눈' };
  if (code >= 95) return { emoji: '⛈️', text: '뇌우' };
  return { emoji: '🌡️', text: '날씨' };
}

/** 여행 날짜 가운데 예보가 있는 날만. */
export function tripForecast(w: LiveWeather, startDate: string, days: number): WeatherDay[] {
  const end = new Date(Date.parse(`${startDate}T00:00:00Z`) + (days - 1) * 864e5).toISOString().slice(0, 10);
  return w.days.filter((d) => d.date >= startDate && d.date <= end);
}

/** 오늘부터 여행 시작까지 며칠 남았는지가 예보 범위 안인지. */
export function forecastReaches(startDate: string, today = new Date().toISOString().slice(0, 10)): boolean {
  const diff = (Date.parse(`${startDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5;
  return diff < FORECAST_DAYS;
}
