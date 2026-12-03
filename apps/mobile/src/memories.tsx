/**
 * 지나간 추억: 다녀온 여행의 일정 기록(고칠 수 없고 지우기만), Memory(글·사진·동영상), 갤러리.
 *
 * - 여행이 끝나면(여행 날짜가 지나면) 그때 남아 있던 일정을 기록으로 굳힌다. 기록은 '여행 계획하기'가 다음 코스를 짤 때 참고한다.
 * - 사진·동영상은 이 휴대폰에만 둔다: 앱 전용 폴더 memories/. 웹 미리보기는 기기 저장소에 (용량이 작아 큰 동영상은 이번에만 보여요).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { learnPreferences, type CourseStop, sampleTripRecord, tripPhase, type PlannedItem, type RecordItem, type TravelPreferences, type TripRecord } from '@travel-one/core';
import { useApp } from './store';

const KEY = 'travel-one/memories/v1';
const WEB_MEDIA = (id: string) => `travel-one/memory-media/${id}`;
const dir = () => `${FS.documentDirectory}memories/`;

export interface MemoryMedia {
  id: string;
  kind: 'image' | 'video';
  /** 앱 폴더 안 파일 이름 (휴대폰). */
  file?: string;
  width?: number;
  height?: number;
}

export interface Memory {
  id: string;
  tripId: string;
  createdAt: string;
  text: string;
  media: MemoryMedia[];
}

interface Stored {
  records: Record<string, TripRecord>;
  memories: Memory[];
  /** 여행 계획하기로 만든 여행: 앱이 짜 준 일정 (끝나면 기록에 같이 남긴다). */
  planned: Record<string, RecordItem[]>;
  /** 지운 기록 (다시 만들지 않는다). */
  deleted: string[];
  /** 여행 계획하기로 만든 여행: 장소 좌표·주소·메뉴 등 (일정 상세·길 안내용). */
  places?: Record<string, TripPlaces>;
}

export interface TripPlaces {
  country: string;
  city: string;
  hotel: { name: string; lat: number; lng: number };
  stops: Array<CourseStop & { day: number }>;
}

const empty: Stored = { records: {}, memories: [], planned: {}, deleted: [] };

/** 고른 사진·동영상 (아직 저장 전). */
export interface PickedMedia {
  uri: string;
  kind: 'image' | 'video';
  width?: number;
  height?: number;
}

interface MemoryState {
  loaded: boolean;
  records: TripRecord[];
  recordOf: (id: string) => TripRecord | undefined;
  memoriesOf: (tripId: string) => Memory[];
  allMemories: Memory[];
  prefs: TravelPreferences | null;
  /** 보여 줄 주소 (없으면 null). */
  uriOf: (m: MemoryMedia) => string | null;
  savePlanned: (tripId: string, items: PlannedItem[]) => void;
  savePlaces: (tripId: string, p: TripPlaces) => void;
  placesOf: (tripId: string) => TripPlaces | undefined;
  addMemory: (tripId: string, text: string, media: PickedMedia[]) => Promise<void>;
  deleteMemory: (id: string) => void;
  deleteRecord: (tripId: string) => void;
  addSampleRecord: () => void;
}

const Ctx = createContext<MemoryState | null>(null);
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const toRecordItems = (list: Array<{ day: number; title: string; category: string; time?: string; place?: string; estimatedCost: number }>): RecordItem[] =>
  list.map((i) => ({ day: i.day, title: i.title, category: i.category, estimatedCost: i.estimatedCost, ...(i.time ? { time: i.time } : {}), ...(i.place ? { place: i.place } : {}) }));

async function blobToDataUrl(uri: string): Promise<string> {
  if (uri.startsWith('data:')) return uri;
  const b = await (await fetch(uri)).blob();
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** 사진·동영상 여러 개 고르기. 취소하면 빈 목록. */
export async function pickMemoryMedia(): Promise<PickedMedia[]> {
  if (Platform.OS !== 'web') {
    const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!p.granted) throw new Error('사진 접근 권한이 꺼져 있어요. 설정에서 켜 주세요');
  }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 10, quality: 0.7, exif: false, videoMaxDuration: 120 });
  if (r.canceled) return [];
  return (r.assets ?? []).map((a) => ({ uri: a.uri, kind: a.type === 'video' ? 'video' : 'image', width: a.width, height: a.height }));
}

export function MemoryProvider({ children }: { children: React.ReactNode }) {
  const { trips, ledgerOf, hydrated, showToast, deleteTrip } = useApp();
  const [st, setSt] = useState<Stored>(empty);
  const [loaded, setLoaded] = useState(false);
  /** 웹 미리보기: 미디어 id → data URL. */
  const web = useRef(new Map<string, string>());
  const [, bump] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) {
          const s = { ...empty, ...(JSON.parse(raw) as Stored) };
          if (Platform.OS === 'web')
            for (const m of s.memories)
              for (const x of m.media) {
                const v = await AsyncStorage.getItem(WEB_MEDIA(x.id)).catch(() => null);
                if (v) web.current.set(x.id, v);
              }
          setSt(s);
        }
      } catch {
        /* 형식이 맞지 않으면 비워 둔다 */
      }
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(KEY, JSON.stringify(st)).catch(() => {});
  }, [st, loaded]);

  // 다녀온 여행은 그때 일정을 기록으로 굳힌다 (한 번만)
  useEffect(() => {
    if (!loaded || !hydrated) return;
    const now = new Date().toISOString();
    const add: Record<string, TripRecord> = {};
    for (const t of trips) {
      if (t.sample || st.records[t.id] || st.deleted.includes(t.id)) continue;
      if (tripPhase(t, now).phase !== 'after') continue;
      const l = ledgerOf(t.id);
      if (!l) continue;
      const stop = l.trip.stops?.[0];
      add[t.id] = { tripId: t.id, name: t.name, country: stop?.country, city: stop?.city, startDate: t.startDate, days: t.days, archivedAt: now, planned: st.planned[t.id], final: toRecordItems(l.timeline()) };
    }
    if (Object.keys(add).length) setSt((s) => ({ ...s, records: { ...s.records, ...add } }));
  }, [loaded, hydrated, trips, ledgerOf, st.records, st.deleted, st.planned]);

  const records = useMemo(() => Object.values(st.records).sort((a, b) => b.startDate.localeCompare(a.startDate)), [st.records]);
  const prefs = useMemo(() => learnPreferences(records), [records]);

  const uriOf = useCallback((m: MemoryMedia) => (Platform.OS === 'web' ? (web.current.get(m.id) ?? null) : m.file ? `${dir()}${m.file}` : null), []);

  const savePlanned = useCallback((tripId: string, items: PlannedItem[]) => setSt((s) => ({ ...s, planned: { ...s.planned, [tripId]: toRecordItems(items) } })), []);

  const savePlaces = useCallback((tripId: string, p: TripPlaces) => setSt((s) => ({ ...s, places: { ...(s.places ?? {}), [tripId]: p } })), []);

  const addMemory = useCallback(
    async (tripId: string, text: string, picked: PickedMedia[]) => {
      const media: MemoryMedia[] = [];
      let tooBig = 0;
      for (const p of picked) {
        const id = newId();
        if (Platform.OS === 'web') {
          const url = await blobToDataUrl(p.uri);
          web.current.set(id, url);
          await AsyncStorage.setItem(WEB_MEDIA(id), url).catch(() => tooBig++);
          media.push({ id, kind: p.kind, width: p.width, height: p.height });
        } else {
          const ext = (p.uri.split('?')[0].match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? (p.kind === 'video' ? 'mp4' : 'jpg')).toLowerCase();
          await FS.makeDirectoryAsync(dir(), { intermediates: true }).catch(() => {});
          const file = `${id}.${ext}`;
          await FS.copyAsync({ from: p.uri, to: `${dir()}${file}` });
          media.push({ id, kind: p.kind, file, width: p.width, height: p.height });
        }
      }
      const m: Memory = { id: newId(), tripId, createdAt: new Date().toISOString(), text: text.trim(), media };
      setSt((s) => ({ ...s, memories: [m, ...s.memories] }));
      bump((v) => v + 1);
      showToast({ text: tooBig ? '추억을 남겼어요 (웹 미리보기는 큰 파일을 저장하지 못해 이번에만 보여요)' : '추억을 남겼어요' });
    },
    [showToast],
  );

  const dropMedia = (list: MemoryMedia[]) => {
    for (const x of list) {
      if (Platform.OS === 'web') {
        web.current.delete(x.id);
        AsyncStorage.removeItem(WEB_MEDIA(x.id)).catch(() => {});
      } else if (x.file) FS.deleteAsync(`${dir()}${x.file}`, { idempotent: true }).catch(() => {});
    }
  };

  const deleteMemory = useCallback((id: string) => {
    setSt((s) => {
      const m = s.memories.find((x) => x.id === id);
      if (m) dropMedia(m.media);
      return { ...s, memories: s.memories.filter((x) => x.id !== id) };
    });
  }, []);

  const deleteRecord = useCallback(
    (tripId: string) => {
      setSt((s) => {
        dropMedia(s.memories.filter((m) => m.tripId === tripId).flatMap((m) => m.media));
        const { [tripId]: _r, ...records } = s.records;
        const { [tripId]: _p, ...planned } = s.planned;
        return { ...s, records, planned, memories: s.memories.filter((m) => m.tripId !== tripId), deleted: [...new Set([...s.deleted, tripId])] };
      });
      // 기기에 남아 있는 여행(결제 기록)도 같이 지운다
      if (ledgerOf(tripId)) deleteTrip(tripId);
      else showToast({ text: '여행 기록을 지웠어요' });
    },
    [ledgerOf, deleteTrip, showToast],
  );

  const addSampleRecord = useCallback(() => {
    const r = sampleTripRecord();
    setSt((s) => ({ ...s, records: { ...s.records, [r.tripId]: r }, deleted: s.deleted.filter((x) => x !== r.tripId) }));
    showToast({ text: `${r.name} 기록을 넣었어요` });
  }, [showToast]);

  const value: MemoryState = {
    loaded,
    records,
    recordOf: (id) => st.records[id],
    memoriesOf: (tripId) => st.memories.filter((m) => m.tripId === tripId),
    allMemories: st.memories,
    prefs,
    uriOf,
    savePlanned,
    savePlaces,
    placesOf: (id) => st.places?.[id],
    addMemory,
    deleteMemory,
    deleteRecord,
    addSampleRecord,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMemories(): MemoryState {
  const v = useContext(Ctx);
  if (!v) throw new Error('MemoryProvider 밖에서 useMemories 사용');
  return v;
}
