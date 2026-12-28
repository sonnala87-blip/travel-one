/**
 * 주소 → 좌표 (숙소를 검색에서 못 찾을 때 주소를 기점으로 코스를 짠다, Son 2026-12-17).
 * 지금은 키 없는 OpenStreetMap Nominatim을 앱에서 바로 부른다 (요청이 드물 때만 쓰는 공개 서버).
 * 정식 버전에서는 서버의 지도 API(구글·카카오 주소 검색)로 바꾼다. 못 찾거나 막히면 null.
 */
export async function geocodeAddress(address: string, countryCode?: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const q = new URLSearchParams({ q: address, format: 'json', limit: '1', 'accept-language': 'ko' });
  if (countryCode && /^[A-Z]{2}$/.test(countryCode)) q.set('countrycodes', countryCode.toLowerCase());
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), 6000);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?${q.toString()}`, { signal: ctl?.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const j = (await r.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
    const hit = j?.[0];
    if (!hit) return null;
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, label: hit.display_name ?? address } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
