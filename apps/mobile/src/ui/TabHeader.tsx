/** 탭 화면 머리: 왼쪽에 큰 제목과 한 줄 설명, 오른쪽에 버튼. 배경은 화면과 같은 색. */
import React from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { BottomTabHeaderProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './theme';
import { s } from './kit';

type Extra = { sub?: string };

export function TabHeader({ options, route }: BottomTabHeaderProps) {
  const insets = useSafeAreaInsets();
  const o = options as typeof options & Extra;
  return (
    <View testID="tab-header" style={{ backgroundColor: C.bg, paddingTop: insets.top + 12, paddingLeft: 20, paddingRight: 8, paddingBottom: 6, flexDirection: 'row', alignItems: 'flex-start' }}>
      <View style={{ flex: 1, paddingTop: 5 }}>
        <Text accessibilityRole="header" style={{ color: C.ink, fontWeight: '800', fontSize: Math.round(26 * C.font), lineHeight: Math.round(33 * C.font) }}>
          {o.title ?? route.name}
        </Text>
        {o.sub ? <Text style={[s.sub, { marginTop: 2 }]}>{o.sub}</Text> : null}
      </View>
      {o.headerRight?.({ canGoBack: false }) ?? null}
    </View>
  );
}

/** 화면 안에서 머리 글을 바꾼다. active가 false면 아무것도 안 한다 (탭이 아닌 화면에서 같이 쓸 때). */
export function useTabHeader({ title, sub, right }: { title?: string; sub?: string; right?: () => React.ReactNode }, active = true) {
  const nav = useNavigation();
  const last = React.useRef(right);
  last.current = right;
  const has = !!right;
  React.useLayoutEffect(() => {
    if (active) nav.setOptions({ ...(title ? { title } : null), sub, ...(has ? { headerRight: () => last.current?.() } : null) } as object);
  }, [nav, title, sub, has, active]);
}
