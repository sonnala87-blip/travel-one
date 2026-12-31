/**
 * 화면별 사용법: 나머지는 반투명 어둡게, 설명할 곳은 노란 테두리로 강조하고 화살표로 가리키며 짧게 설명한다.
 *
 * - 화면마다 처음 들어가면 한 번 저절로 보이고, 화면 위 '?'를 누르면 다시 볼 수 있다.
 * - 강조할 곳은 <CoachSpot id="…">로 감싼다. 설명은 coachSteps.ts에 화면별로 있다.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Dimensions, Modal, Pressable, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationRouteContext } from '@react-navigation/native';
import { COACH_STEPS, type CoachStep } from './coachSteps';
import Ionicons from '@expo/vector-icons/Ionicons';
import { C } from './theme';
import { useHeadInk } from './headInk';

const KEY = 'travel-one/coach-seen/v1';
const GOLD = '#ffd54a';

type Rect = { x: number; y: number; w: number; h: number };
export interface Scroller {
  scrollBy: (dy: number) => void;
}

interface CoachApi {
  /** 화면(route.key)이 지금 보이는 사용법 이름. */
  setScreen: (scope: string, key: string | null, focused: boolean) => void;
  spot: (scope: string, id: string, node: View | null) => void;
  /** 화면의 스크롤 (강조할 곳이 화면 밖이면 스크롤해서 보이게). */
  scroller: (scope: string, s: Scroller | null) => void;
  start: (scope?: string) => void;
  resetSeen: () => void;
}

const Ctx = createContext<CoachApi | null>(null);
/** 사용법 이름을 화면이 바꿀 때 (예: 여행 계획하기의 단계). */
const VariantCtx = createContext<((key: string | null) => void) | null>(null);

export function CoachProvider({ children }: { children: React.ReactNode }) {
  const spots = useRef(new Map<string, View>());
  const scrollers = useRef(new Map<string, Scroller>());
  const screens = useRef(new Map<string, string>());
  const focused = useRef<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  /** 사용법은 앱을 처음 쓸 때 한 화면에서만 저절로 뜬다. '처음부터 다시 보기'를 누르면 다시 화면마다. */
  const replay = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [run, setRun] = useState<{ scope: string; key: string; steps: CoachStep[]; i: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => (seen.current = new Set(v ? (JSON.parse(v) as string[]) : [])))
      .catch(() => (seen.current = new Set()));
  }, []);

  const markSeen = (key: string) => {
    if (!seen.current) seen.current = new Set();
    seen.current.add(key);
    AsyncStorage.setItem(KEY, JSON.stringify([...seen.current])).catch(() => {});
  };

  const begin = useCallback((scope: string, key: string) => {
    const steps = COACH_STEPS[key];
    if (!steps?.length) return;
    markSeen(key);
    setRect(null);
    setRun({ scope, key, steps, i: 0 });
  }, []);

  const autoStart = useCallback(
    (scope: string, key: string) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const tryNow = (n: number) => {
          if (focused.current !== scope || screens.current.get(scope) !== key) return;
          if (!seen.current) return n < 10 ? void setTimeout(() => tryNow(n + 1), 200) : undefined;
          if (!seen.current.has(key) && (replay.current || seen.current.size === 0)) begin(scope, key);
        };
        tryNow(0);
      }, 800);
    },
    [begin],
  );

  const api: CoachApi = {
    setScreen: (scope, key, isFocused) => {
      if (key) screens.current.set(scope, key);
      else screens.current.delete(scope);
      if (isFocused) {
        focused.current = scope;
        if (key) autoStart(scope, key);
      } else if (focused.current === scope) focused.current = null;
    },
    spot: (scope, id, node) => {
      const k = `${scope}|${id}`;
      if (node) spots.current.set(k, node);
      else spots.current.delete(k);
    },
    scroller: (scope, sc) => {
      if (sc) scrollers.current.set(scope, sc);
      else scrollers.current.delete(scope);
    },
    start: (scope) => {
      const sc = scope ?? focused.current;
      const key = sc ? screens.current.get(sc) : undefined;
      if (sc && key) begin(sc, key);
    },
    resetSeen: () => {
      seen.current = new Set();
      replay.current = true;
      AsyncStorage.removeItem(KEY).catch(() => {});
    },
  };
  const apiRef = useRef(api);
  apiRef.current = api;
  const stable = useRef<CoachApi>({
    setScreen: (...a) => apiRef.current.setScreen(...a),
    spot: (...a) => apiRef.current.spot(...a),
    scroller: (...a) => apiRef.current.scroller(...a),
    start: (...a) => apiRef.current.start(...a),
    resetSeen: () => apiRef.current.resetSeen(),
  }).current;

  // 지금 단계가 가리키는 곳의 위치 재기.
  // 화면이 아직 자리 잡는 중일 수 있어 몇 번 다시 재고, 화면 밖(아래로 스크롤해야 보이는 곳)이면 스크롤해서 보이게 한 뒤 다시 잰다.
  useEffect(() => {
    if (!run) return;
    const st = run.steps[run.i];
    setRect(null);
    if (!st.target) return;
    const node = spots.current.get(`${run.scope}|${st.target}`) ?? spots.current.get(`*|${st.target}`);
    if (!node) return;
    let alive = true;
    let scrolled = false;
    const measure = () =>
      new Promise<Rect | null>((res) => {
        try {
          node.measureInWindow((x, y, w, hh) => res(w > 0 && hh > 0 ? { x, y, w, h: hh } : null));
        } catch {
          res(null);
        }
      });
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
    const pass = async () => {
      const m = await measure();
      if (!alive || !m) return;
      const H = Dimensions.get('window').height;
      const sc = scrollers.current.get(run.scope);
      // 화면 밖이거나 아래쪽에 반쯤 걸쳐 있으면 위쪽 1/4 지점으로 스크롤
      if (!scrolled && sc && (m.y + Math.min(m.h, 120) > H - 40 || m.y < 0)) {
        scrolled = true;
        sc.scrollBy(m.y - H * 0.25);
        at(380, pass);
        return;
      }
      setRect(m);
    };
    at(60, pass);
    at(320, pass);
    at(800, pass);
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
    };
  }, [run]);

  const next = () => setRun((r) => (r && r.i + 1 < r.steps.length ? { ...r, i: r.i + 1 } : null));
  const prev = () => setRun((r) => (r && r.i > 0 ? { ...r, i: r.i - 1 } : r));

  return (
    <Ctx.Provider value={stable}>
      {children}
      {run ? <Overlay step={run.steps[run.i]} index={run.i} total={run.steps.length} rect={rect} onNext={next} onPrev={prev} onClose={() => setRun(null)} /> : null}
    </Ctx.Provider>
  );
}

export function useCoach(): CoachApi | null {
  return useContext(Ctx);
}

/** 강조할 곳. scope를 안 주면 지금 화면. */
export function CoachSpot({ id, children, style, scope }: { id: string; children: React.ReactNode; style?: StyleProp<ViewStyle>; scope?: string }) {
  const c = useContext(Ctx);
  const route = useContext(NavigationRouteContext);
  const sc = scope ?? route?.key ?? '*';
  const ref = useCallback((n: View | null) => c?.spot(sc, id, n), [c, sc, id]);
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
}

/** 화면 묶음(navigator)의 screenLayout: 화면마다 사용법을 붙인다. */
export function CoachScreen({ name, scope, navigation, children }: { name: string; scope: string; navigation: { isFocused: () => boolean; addListener: (e: 'focus' | 'blur', cb: () => void) => () => void }; children: React.ReactNode }) {
  const c = useContext(Ctx);
  const [variant, setVariant] = useState<string | null>(null);
  // 여행이 없을 때 첫 화면(Welcome)은 홈과 같은 사용법
  const base = name === 'Welcome' ? 'Home' : name;
  const key = variant ? `${base}:${variant}` : base;
  useEffect(() => {
    if (!c) return;
    const has = !!COACH_STEPS[key];
    c.setScreen(scope, has ? key : null, navigation.isFocused());
    const a = navigation.addListener('focus', () => c.setScreen(scope, has ? key : null, true));
    const b = navigation.addListener('blur', () => c.setScreen(scope, has ? key : null, false));
    return () => {
      a();
      b();
    };
  }, [c, scope, key, navigation]);
  return <VariantCtx.Provider value={setVariant}>{children}</VariantCtx.Provider>;
}

/** 한 화면 안에서 단계마다 다른 사용법 (예: 'flights'). */
export function useCoachVariant(variant: string | null) {
  const set = useContext(VariantCtx);
  useEffect(() => {
    set?.(variant);
  }, [set, variant]);
}

/** 화면 위 '?' 버튼: 이 화면 사용법 다시 보기. */
export function HelpButton({ scope, light, label }: { scope?: string; light?: boolean; /** 아이콘 옆 글 */ label?: string }) {
  const ink = useHeadInk() ?? C.ink;
  const c = useContext(Ctx);
  const route = useContext(NavigationRouteContext);
  const sc = scope ?? route?.key;
  return (
    <CoachSpot id="help" scope={sc}>
      <Pressable onPress={() => c?.start(sc)} hitSlop={10} accessibilityRole="button" accessibilityLabel="사용법" testID="help" style={{ ...(label ? { flexDirection: 'row', gap: 8, paddingHorizontal: 10, minHeight: 44 } : { width: 40, height: 40, marginHorizontal: 2 }), borderRadius: 20, borderWidth: light ? 1.5 : 0, borderColor: 'rgba(255,255,255,0.8)', alignItems: 'center', justifyContent: 'center', backgroundColor: light ? 'rgba(0,0,0,0.25)' : 'transparent' }}>
        <Ionicons name="help-circle-outline" size={light ? 22 : 26} color={light ? '#fff' : ink} />
        {label ? <Text style={{ color: ink, fontSize: Math.round(15 * C.font), fontWeight: '500' }}>{label}</Text> : null}
      </Pressable>
    </CoachSpot>
  );
}

function Overlay({ step, index, total, rect, onNext, onPrev, onClose }: { step: CoachStep; index: number; total: number; rect: Rect | null; onNext: () => void; onPrev: () => void; onClose: () => void }) {
  const { width: W, height: H } = useWindowDimensions();
  // 강조할 곳은 앱 화면 창에서 재고, 강조 그림은 따로 뜨는 창(Modal)에 그린다.
  // 안드로이드는 두 창의 위쪽 기준이 상태 표시줄 높이만큼 달라서, Modal 안 기준점도 같은 방법으로 재 그 차이를 뺀다.
  const rootRef = useRef<View>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const measureOrigin = () => {
    try {
      rootRef.current?.measureInWindow((x, y) => setOrigin((o) => (o && o.x === x && o.y === y ? o : { x, y })));
    } catch {
      setOrigin({ x: 0, y: 0 });
    }
  };
  const dim = 'rgba(8,12,20,0.72)';
  const pad = 6;
  const local = rect && origin ? { ...rect, x: rect.x - origin.x, y: rect.y - origin.y } : null;
  // 화면 밖(아래로 스크롤해야 보이는 곳)이면 가운데 설명만
  const on = local && local.y < H - 24 && local.y + local.h > 24 ? local : null;
  const r = on ? { x: Math.max(4, on.x - pad), y: Math.max(4, on.y - pad), w: Math.min(W - 8, on.w + pad * 2), h: Math.min(on.h + pad * 2, H - Math.max(4, on.y - pad) - 4) } : null;
  // 가리키는 곳이 화면 아래쪽이면 설명은 위에
  const below = r ? r.y + r.h / 2 < H * 0.55 : true;
  const bw = Math.min(330, W - 32);
  const cx = r ? r.x + r.w / 2 : W / 2;
  const bl = Math.max(16, Math.min(W - bw - 16, cx - bw / 2));
  const arrowLen = 34;
  const last = index + 1 === total;

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View ref={rootRef} collapsable={false} style={{ flex: 1 }} onLayout={measureOrigin}>
      <Pressable style={{ flex: 1 }} onPress={onNext} testID="coach-overlay" accessibilityLabel="다음 설명">
        {r ? (
          <>
            <View style={{ position: 'absolute', left: 0, top: 0, width: W, height: r.y, backgroundColor: dim }} />
            <View style={{ position: 'absolute', left: 0, top: r.y + r.h, width: W, bottom: 0, backgroundColor: dim }} />
            <View style={{ position: 'absolute', left: 0, top: r.y, width: r.x, height: r.h, backgroundColor: dim }} />
            <View style={{ position: 'absolute', left: r.x + r.w, top: r.y, right: 0, height: r.h, backgroundColor: dim }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderWidth: 3, borderColor: GOLD, borderRadius: 12 }} />
            {/* 화살표 */}
            <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(10, Math.min(W - 20, cx)) - 1.5, top: below ? r.y + r.h + 10 : r.y - 10 - arrowLen, width: 3, height: arrowLen, backgroundColor: GOLD }} />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: Math.max(10, Math.min(W - 20, cx)) - 9,
                top: below ? r.y + r.h + 2 : r.y - 2 - 12,
                width: 0,
                height: 0,
                borderLeftWidth: 9,
                borderRightWidth: 9,
                borderLeftColor: 'transparent',
                borderRightColor: 'transparent',
                ...(below ? { borderBottomWidth: 12, borderBottomColor: GOLD } : { borderTopWidth: 12, borderTopColor: GOLD }),
              }}
            />
          </>
        ) : (
          <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: dim }} />
        )}
        <View
          style={{
            position: 'absolute',
            left: bl,
            width: bw,
            ...(r ? (below ? { top: Math.min(H - 220, r.y + r.h + 10 + arrowLen + 4) } : { bottom: Math.min(H - 220, H - (r.y - 10 - arrowLen - 4)) }) : { top: H * 0.32 }),
            backgroundColor: '#fff',
            borderRadius: 14,
            padding: 16,
            borderWidth: 2,
            borderColor: GOLD,
          }}
          testID="coach-bubble"
        >
          <Text style={{ color: '#8a6d00', fontWeight: '800', fontSize: 12 }}>
            사용법 {index + 1}/{total}
          </Text>
          <Text style={{ fontWeight: '800', fontSize: 17, color: '#111418', marginTop: 2 }}>{step.title}</Text>
          <Text style={{ fontSize: 14, lineHeight: 20, color: '#3a414a', marginTop: 4 }}>{step.text}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" testID="coach-skip">
              <Text style={{ color: '#5b636e', fontWeight: '700' }}>건너뛰기</Text>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {index > 0 ? (
                <Pressable onPress={onPrev} hitSlop={8} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#d5dae0' }}>
                  <Text style={{ fontWeight: '700', color: '#111418' }}>이전</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={onNext} hitSlop={8} accessibilityRole="button" testID="coach-next" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: '#111418' }}>
                <Text style={{ fontWeight: '800', color: '#fff' }}>{last ? '알겠어요' : '다음'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Pressable>
      </View>
    </Modal>
  );
}
