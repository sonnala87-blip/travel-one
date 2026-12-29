/**
 * 책장 넘기는 듯한 전환 (Son 2026-12-17): pageKey가 바뀌면 새 페이지가 왼쪽 모서리를 축으로 펼쳐지며 들어온다.
 * 뒤로 갈 때(back)는 오른쪽 모서리를 축으로 반대 방향. 약 0.5초, '동작 줄이기'가 켜져 있으면 바로 바뀐다.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import { C } from './theme';

export function PageTurn({ pageKey, back, children }: { pageKey: string; back?: boolean; children: React.ReactNode }) {
  const t = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then(setReduce).catch(() => {});
  }, []);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduce) return;
    t.setValue(0);
    Animated.timing(t, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const rotate = t.interpolate({ inputRange: [0, 1], outputRange: [back ? '75deg' : '-75deg', '0deg'] });
  const shade = t.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.45, 0.12, 0] });
  return (
    <View style={{ overflow: 'visible' }}>
      <Animated.View
        testID="page-turn"
        style={{
          gap: C.gap,
          transformOrigin: back ? 'right center' : 'left center',
          transform: [{ perspective: 1400 }, { rotateY: rotate }],
          opacity: t.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.3, 1, 1] }),
        }}
      >
        {children}
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: '#000', opacity: shade }} />
      </Animated.View>
    </View>
  );
}
