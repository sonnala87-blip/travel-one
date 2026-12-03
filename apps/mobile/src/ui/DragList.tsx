/**
 * 끌어서 순서 바꾸는 목록: 줄 왼쪽 ≡ 손잡이를 누른 채 위아래로 끌면 놓는 자리에 파란 줄이 생기고, 놓으면 그 자리로 옮긴다.
 * 끄는 동안은 화면 스크롤을 막는다 (안드로이드에서 스크롤이 손가락을 가져가지 않게).
 * 추가 라이브러리 없이 PanResponder + Animated.
 */
import React, { useRef, useState } from 'react';
import { Animated, PanResponder, Text, View } from 'react-native';
import { C } from './theme';
import { useScreenScroll } from './kit';

export function DragList<K extends string>({ keys, onReorder, renderRow, testID }: { keys: K[]; onReorder: (next: K[]) => void; renderRow: (k: K, handle: React.ReactNode, index: number) => React.ReactNode; testID?: string }) {
  const layouts = useRef<Record<string, { y: number; h: number }>>({});
  const [drag, setDrag] = useState<{ key: K; target: number } | null>(null);
  const dy = useRef(new Animated.Value(0)).current;
  const scroller = useScreenScroll();
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const reorderRef = useRef(onReorder);
  reorderRef.current = onReorder;
  const scrollRef = useRef(scroller);
  scrollRef.current = scroller;

  const targetFor = (key: K, moved: number) => {
    const list = keysRef.current;
    const me = layouts.current[key];
    if (!me) return list.indexOf(key);
    const center = me.y + me.h / 2 + moved;
    let t = 0;
    for (const k of list) {
      if (k === key) continue;
      const l = layouts.current[k];
      if (l && l.y + l.h / 2 < center) t++;
    }
    return t;
  };

  const responders = useRef(new Map<K, ReturnType<typeof PanResponder.create>>()).current;
  const responderFor = (key: K) => {
    if (!responders.has(key))
      responders.set(
        key,
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderTerminationRequest: () => false,
          onShouldBlockNativeResponder: () => true,
          onPanResponderGrant: () => {
            scrollRef.current?.setLocked(true);
            dy.setValue(0);
            setDrag({ key, target: keysRef.current.indexOf(key) });
          },
          onPanResponderMove: (_e, g) => {
            dy.setValue(g.dy);
            const t = targetFor(key, g.dy);
            setDrag((d) => (d && d.target === t ? d : { key, target: t }));
          },
          onPanResponderRelease: (_e, g) => finish(key, g.dy),
          onPanResponderTerminate: (_e, g) => finish(key, g.dy),
        }),
      );
    return responders.get(key)!;
  };

  const finish = (key: K, moved: number) => {
    scrollRef.current?.setLocked(false);
    const list = keysRef.current;
    const from = list.indexOf(key);
    const to = targetFor(key, moved);
    dy.setValue(0);
    setDrag(null);
    if (from < 0 || to === from) return;
    const next = list.filter((k) => k !== key);
    next.splice(to, 0, key);
    reorderRef.current(next);
  };

  // 놓을 자리 표시 줄의 위치
  let lineY: number | null = null;
  if (drag) {
    const others = keys.filter((k) => k !== drag.key);
    const before = others[drag.target - 1];
    const after = others[drag.target];
    const lb = before ? layouts.current[before] : undefined;
    const la = after ? layouts.current[after] : undefined;
    lineY = la ? la.y - 2 : lb ? lb.y + lb.h - 2 : null;
  }

  return (
    <View testID={testID}>
      {keys.map((k, i) => {
        const on = drag?.key === k;
        const handle = (
          <View
            {...responderFor(k).panHandlers}
            accessibilityLabel="끌어서 순서 바꾸기"
            testID={testID ? `${testID}-handle-${k}` : undefined}
            style={{ width: 34, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: on ? C.tint : 'transparent' }}
          >
            <Text style={{ fontSize: 20, color: on ? C.accent : C.mute, fontWeight: '900' }}>≡</Text>
          </View>
        );
        return (
          <Animated.View
            key={k}
            onLayout={(e) => (layouts.current[k] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height })}
            style={on ? { transform: [{ translateY: dy }], zIndex: 10, elevation: 8, backgroundColor: C.card, borderRadius: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } } : undefined}
          >
            {renderRow(k, handle, i)}
          </Animated.View>
        );
      })}
      {lineY != null ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: lineY, height: 4, borderRadius: 2, backgroundColor: C.accent }} /> : null}
    </View>
  );
}
