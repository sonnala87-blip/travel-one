/**
 * 화면 스타일 상태: 고른 프리셋, 나만의 프리셋 목록, 여행별 프리셋, 화면 모드(밝게/어둡게/자동).
 * 이 휴대폰에 저장한다 (AsyncStorage). 색·모양이 바뀌면 theme.C를 새로 채우고 version을 올려 화면을 다시 그린다.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { applyTheme, makeTokens } from '../ui/theme';
import { useApp } from '../store';
import { BUILTIN, DEFAULT_PRESET, builtinOf, type ModeSetting, type StylePreset } from './presets';

const KEY = 'travel-one/style/v1';

interface Saved {
  mode: ModeSetting;
  activeId: string;
  custom: StylePreset[];
  /** 여행마다 다른 프리셋 (tripId → presetId). */
  perTrip: Record<string, string>;
  /** 첫 실행 때 스타일을 골랐는지. */
  picked: boolean;
}

const initial: Saved = { mode: 'light', activeId: DEFAULT_PRESET, custom: [], perTrip: {}, picked: false };

interface StyleApi {
  loaded: boolean;
  /** 지금 화면에 쓰는 프리셋 (여행별 프리셋이 있으면 그것). */
  preset: StylePreset;
  /** 전체 기본으로 고른 프리셋 id. */
  activeId: string;
  presets: StylePreset[];
  custom: StylePreset[];
  mode: ModeSetting;
  dark: boolean;
  picked: boolean;
  /** 색·모양이 바뀔 때마다 올라간다 (화면을 다시 그리는 key). */
  version: number;
  /** 지금 여행에 붙은 프리셋 id (없으면 null). */
  tripPresetId: string | null;
  select: (id: string) => void;
  setMode: (m: ModeSetting) => void;
  /** 지금 프리셋 고치기. 기본 스타일이면 복사본(나만의 프리셋)을 만들어 고친다. 고친 프리셋 id를 돌려준다. */
  update: (patch: Partial<StylePreset>) => string;
  /** 지금 프리셋을 바탕으로 새 프리셋. */
  createFrom: (id: string, name?: string) => string;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** 기본 스타일 값으로 되돌리기 (나만의 프리셋이면 바탕이 된 스타일로). */
  reset: (id: string) => void;
  setForTrip: (tripId: string, presetId: string | null) => void;
  markPicked: () => void;
  /** 바로 전 상태로 되돌리기 (바꾼 뒤 '되돌리기'). */
  undo: () => void;
}

const Ctx = createContext<StyleApi | null>(null);

const nightNow = () => {
  const h = new Date().getHours();
  return h >= 19 || h < 7;
};

export function StyleProvider({ children }: { children: React.ReactNode }) {
  const { activeTripId, showToast } = useApp();
  const [st, setSt] = useState<Saved>(initial);
  const [loaded, setLoaded] = useState(false);
  const prev = useRef<Saved | null>(null);
  const system = useColorScheme();
  const [night, setNight] = useState(nightNow());

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (v) setSt({ ...initial, ...(JSON.parse(v) as Partial<Saved>) });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (st.mode !== 'time') return;
    setNight(nightNow());
    const h = setInterval(() => setNight(nightNow()), 60_000);
    return () => clearInterval(h);
  }, [st.mode]);

  const save = useCallback((f: (s: Saved) => Saved, undoable = false) => {
    setSt((s) => {
      const n = f(s);
      if (undoable) prev.current = s;
      AsyncStorage.setItem(KEY, JSON.stringify(n)).catch(() => {});
      return n;
    });
  }, []);

  const presets = useMemo(() => [...BUILTIN, ...st.custom], [st.custom]);
  const find = useCallback((id: string | undefined) => (id ? presets.find((p) => p.id === id) : undefined), [presets]);
  const tripPresetId = activeTripId && st.perTrip[activeTripId] && find(st.perTrip[activeTripId]) ? st.perTrip[activeTripId] : null;
  const preset = find(tripPresetId ?? st.activeId) ?? BUILTIN[0];
  const dark = st.mode === 'dark' || (st.mode === 'auto' && system === 'dark') || (st.mode === 'time' && night);

  // 색·모양 토큰을 지금 값으로 (렌더 중에 바로 바꿔 아래 화면들이 새 값을 읽게)
  const sig = `${dark}|${preset.accent}|${preset.corner}|${preset.bigText}`;
  const ver = useRef({ sig: '', n: 0 });
  if (ver.current.sig !== sig) {
    applyTheme(makeTokens({ dark, accent: preset.accent, corner: preset.corner, bigText: preset.bigText }));
    ver.current = { sig, n: ver.current.n + 1 };
  }

  const toastUndo = useCallback(
    (text: string) => {
      showToast({ text, action: { label: '되돌리기', run: () => undoRef.current() } });
    },
    [showToast],
  );
  const undoRef = useRef<() => void>(() => {});
  undoRef.current = () => {
    const p = prev.current;
    if (!p) return;
    prev.current = null;
    save(() => p);
  };

  const newId = () => `my-${Date.now().toString(36)}`;
  const nextName = (list: StylePreset[]) => {
    let n = list.length + 1;
    while (list.some((p) => p.name === `내 프리셋 ${n}`)) n++;
    return `내 프리셋 ${n}`;
  };

  const api: StyleApi = {
    loaded,
    preset,
    activeId: st.activeId,
    presets,
    custom: st.custom,
    mode: st.mode,
    dark,
    picked: st.picked,
    version: ver.current.n,
    tripPresetId,
    select: (id) => {
      const p = find(id);
      if (!p) return;
      save((s) => {
        // 여행에 붙은 프리셋을 쓰는 중이면 그 여행 프리셋을 바꾼다
        if (activeTripId && s.perTrip[activeTripId]) return { ...s, perTrip: { ...s.perTrip, [activeTripId]: id } };
        return { ...s, activeId: id };
      }, true);
      toastUndo(`화면 스타일을 '${p.name}'(으)로 바꿨어요`);
    },
    setMode: (m) => save((s) => ({ ...s, mode: m })),
    update: (patch) => {
      const cur = preset;
      if (cur.builtin) {
        const id = newId();
        const copy: StylePreset = { ...cur, ...patch, id, name: nextName(st.custom), builtin: false, base: cur.id };
        save((s) => ({ ...s, custom: [...s.custom, copy], ...(tripPresetId && activeTripId ? { perTrip: { ...s.perTrip, [activeTripId]: id } } : { activeId: id }) }));
        showToast({ text: `'${cur.name}'을(를) 바탕으로 '${copy.name}'을(를) 만들어 고쳤어요` });
        return id;
      }
      save((s) => ({ ...s, custom: s.custom.map((p) => (p.id === cur.id ? { ...p, ...patch } : p)) }));
      return cur.id;
    },
    createFrom: (id, name) => {
      const b = find(id) ?? BUILTIN[0];
      const nid = newId();
      const copy: StylePreset = { ...b, id: nid, name: name?.trim() || nextName(st.custom), builtin: false, base: b.builtin ? b.id : b.base };
      save((s) => ({ ...s, custom: [...s.custom, copy], activeId: nid }), true);
      return nid;
    },
    rename: (id, name) => save((s) => ({ ...s, custom: s.custom.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)) })),
    remove: (id) =>
      save(
        (s) => ({
          ...s,
          custom: s.custom.filter((p) => p.id !== id),
          activeId: s.activeId === id ? DEFAULT_PRESET : s.activeId,
          perTrip: Object.fromEntries(Object.entries(s.perTrip).filter(([, v]) => v !== id)),
        }),
        true,
      ),
    reset: (id) => {
      const p = find(id);
      if (!p) return;
      const b = builtinOf(p.builtin ? p.id : (p.base ?? DEFAULT_PRESET)) ?? BUILTIN[0];
      if (p.builtin) return;
      save((s) => ({ ...s, custom: s.custom.map((x) => (x.id === id ? { ...b, id: x.id, name: x.name, builtin: false, base: b.id } : x)) }), true);
      toastUndo(`'${p.name}'을(를) '${b.name}' 기본값으로 되돌렸어요`);
    },
    setForTrip: (tripId, presetId) =>
      save((s) => {
        const perTrip = { ...s.perTrip };
        if (presetId) perTrip[tripId] = presetId;
        else delete perTrip[tripId];
        return { ...s, perTrip };
      }),
    markPicked: () => save((s) => ({ ...s, picked: true })),
    undo: () => undoRef.current(),
  };

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useStyle(): StyleApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('StyleProvider 밖');
  return c;
}
