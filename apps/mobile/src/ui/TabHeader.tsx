/** 탭 화면 머리: 왼쪽에 큰 제목과 한 줄 설명, 오른쪽에 버튼. 배경은 화면과 같은 색. */
import React from 'react';
import { Text, View } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import type { BottomTabHeaderProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './theme';
import { s } from './kit';
import { HeadInk } from './headInk';
import { HelpButton } from './Coach';
import { MenuButton } from './MenuButton';

type Extra = { sub?: string };

export function TabHeader({ options, route }: BottomTabHeaderProps) {
  const o = options as typeof options & Extra;
  // 승차권·첫 장 모양의 홈은 제목 대신 '사용법'과 '내 메뉴'만 (바로 아래 여행 그림이 제목)
  if (route.name === 'Start' && C.skin !== 'plain')
    return (
      <HeaderBox>
        <View style={{ flex: 1, alignItems: 'flex-start', marginLeft: -8 }}>
          <HelpButton scope={route.key} label="사용법" />
        </View>
        <MenuButton scope={route.key} label="내 메뉴" />
      </HeaderBox>
    );
  return <HeaderBar title={o.title ?? route.name} sub={o.sub} right={o.headerRight?.({ canGoBack: false })} long={route.name === 'Home' ? 6 : 9} />;
}

/** 머리 바탕. 2안에서는 먹색이고, 그 화면을 보는 동안 휴대폰 상태 표시줄 글자를 밝게 한다. */
function HeaderBox({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  return (
    <HeadInk.Provider value={C.hero ? C.onHero : undefined}>
      {C.hero && focused ? <StatusBar style="light" /> : null}
      <View testID="tab-header" style={{ backgroundColor: C.hero ?? C.bg, paddingTop: insets.top + 12, paddingLeft: 20, paddingRight: 8, paddingBottom: C.hero ? 14 : 6, flexDirection: 'row', alignItems: 'flex-start' }}>
        {children}
      </View>
    </HeadInk.Provider>
  );
}

/** 큰 제목과 한 줄 설명, 오른쪽 버튼. */
export function HeaderBar({ title, sub, right, long = 9 }: { title: string; sub?: string; right?: React.ReactNode; /** 이 글자 수를 넘는 제목은 줄인다 (오른쪽에 날씨가 있으면 더 일찍) */ long?: number }) {
  // 승차권·첫 장 모양은 제목이 크다. 긴 제목은 한 단계 줄인다
  const size = C.skin === 'plain' ? 26 : title.length * C.font > long ? 27 : 34;
  return (
    <HeaderBox>
      <View style={{ flex: 1, paddingTop: size === 34 ? 0 : 5 }}>
        <Text accessibilityRole="header" style={{ color: C.hero ? C.onHero : C.ink, fontWeight: '800', fontSize: Math.round(size * C.font), lineHeight: Math.round(size * 1.28 * C.font) }}>
          {title}
        </Text>
        {sub ? <Text style={[s.sub, { marginTop: 2 }, C.hero ? { color: C.heroMute } : null]}>{sub}</Text> : null}
      </View>
      {right ?? null}
    </HeaderBox>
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
