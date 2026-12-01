/**
 * 참고 사진: 장소 이름으로 위키백과(한국어 → 영어) 대표 사진을 찾아 보여 준다. 키 없이 동작하고, 못 찾으면 아무것도 안 그린다.
 * 실제 장소 API(Google Places 사진)가 붙으면 그 사진을 먼저 쓴다.
 */
import React, { useEffect, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { C } from './theme';

export interface Photo {
  url: string;
  title: string;
  page: string;
}

const cache = new Map<string, Photo | null>();
const inflight = new Map<string, Promise<Photo | null>>();

async function search(lang: 'ko' | 'en', q: string): Promise<Photo | null> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(q)}&prop=pageimages&piprop=thumbnail&pithumbsize=800`;
  const ctl = new AbortController();
  const h = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    const j = (await r.json()) as { query?: { pages?: Record<string, { title: string; thumbnail?: { source: string } }> } };
    const p = Object.values(j.query?.pages ?? {})[0];
    if (!p?.thumbnail?.source) return null;
    return { url: p.thumbnail.source, title: p.title, page: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}` };
  } catch {
    return null;
  } finally {
    clearTimeout(h);
  }
}

/** '점심 · 이치란 도톤보리점' → '이치란 도톤보리점', 항공·체크인 같은 일정은 찾지 않는다. */
export const photoQuery = (name: string) => name.replace(/^(점심|저녁|간식)\s*·\s*/, '').replace(/\s*체크인.*$/, '').trim();

export function findPhoto(name: string, city?: string): Promise<Photo | null> {
  const q = photoQuery(name);
  const key = `${q}|${city ?? ''}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  if (inflight.has(key)) return inflight.get(key)!;
  const p = (async () => {
    const r = (await search('ko', q)) ?? (city ? await search('ko', `${q} ${city}`) : null);
    cache.set(key, r);
    inflight.delete(key);
    return r;
  })();
  inflight.set(key, p);
  return p;
}

export function usePhoto(name: string | undefined, city?: string): Photo | null | undefined {
  const [p, setP] = useState<Photo | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setP(undefined);
    if (!name) return setP(null);
    findPhoto(name, city).then((r) => alive && setP(r));
    return () => {
      alive = false;
    };
  }, [name, city]);
  return p;
}

/** 사진 한 장 + 출처. */
export function RefPhoto({ name, city, height = 180, caption, testID }: { name: string; city?: string; height?: number; caption?: string; testID?: string }) {
  const p = usePhoto(name, city);
  if (!p) return null;
  return (
    <Pressable onPress={() => Linking.openURL(p.page).catch(() => {})} accessibilityRole="imagebutton" accessibilityLabel={`${p.title} 사진`} testID={testID}>
      <Image source={{ uri: p.url }} style={{ width: '100%', height, borderRadius: 12, backgroundColor: '#e9eef6' }} resizeMode="cover" />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text style={{ fontSize: 12, color: C.ink, fontWeight: '700' }} numberOfLines={1}>
          {caption ?? p.title}
        </Text>
        <Text style={{ fontSize: 11, color: C.mute }}>사진: 위키백과</Text>
      </View>
    </Pressable>
  );
}
