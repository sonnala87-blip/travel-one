/**
 * 아래 탭 5가지 모양: 기본 막대 · 떠 있는 알약 · 아이콘 + 점 · 위쪽 선 표시 · 강조 칸.
 * 아이콘은 고른 아이콘 모양을 따른다 (이모지면 이모지 탭).
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, mix } from './theme';
import type { TabStyle } from '../style/presets';

type IonName = React.ComponentProps<typeof Ionicons>['name'];
const ICON: Record<string, { ion: string; emoji: string }> = {
  Start: { ion: 'home', emoji: '🏠' },
  Home: { ion: 'home', emoji: '🏠' },
  Plan: { ion: 'calendar', emoji: '🗓️' },
  Money: { ion: 'wallet', emoji: '👛' },
  Transactions: { ion: 'receipt', emoji: '🧾' },
  Settlement: { ion: 'people', emoji: '👥' },
  Me: { ion: 'ellipsis-horizontal-circle', emoji: '⋯' },
};
const HOME_EMOJI: Record<string, string> = { sunny: '☀️', map: '🗺️', sparkles: '✨', home: '🏠' };

export function TabBar({ state, descriptors, navigation, look, labels, hidden = {}, homeIcon = 'home' }: BottomTabBarProps & { look: TabStyle; labels: boolean; hidden?: Record<string, string | undefined>; homeIcon?: string }) {
  // 숨긴 탭에 있으면 그 탭을 묶은 탭에 불을 켠다
  const curName = state.routes[state.index]?.name;
  const lit = (curName && hidden[curName]) || curName;
  const insets = useSafeAreaInsets();
  const pill = look === 'pill';
  const bottom = insets.bottom;
  return (
    <View style={{ backgroundColor: pill ? C.bg : 'transparent' }}>
      <View
        testID="tabbar"
        style={[
          { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: C.hero ? C.bg : C.card },
          pill
            ? { marginHorizontal: 16, marginBottom: bottom + 10, marginTop: 4, borderRadius: 32, paddingVertical: 8, paddingHorizontal: 4, borderWidth: 1, borderColor: C.line, boxShadow: `0px 10px 24px -12px ${C.dark ? 'rgba(0,0,0,0.8)' : 'rgba(0,0,0,0.45)'}` }
            : { borderTopWidth: 1, borderTopColor: C.line, paddingBottom: bottom + (look === 'dot' ? 14 : 8), paddingTop: look === 'top' ? 0 : look === 'dot' ? 12 : 8, paddingHorizontal: 6 },
        ]}
      >
        {state.routes.map((route) => {
          if (hidden[route.name]) return null;
          const on = lit === route.name;
          const { options } = descriptors[route.key];
          const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : (options.title ?? route.name);
          const badge = options.tabBarBadge;
          const ic = route.name === 'Home' ? { ion: homeIcon, emoji: HOME_EMOJI[homeIcon] ?? '🏠' } : (ICON[route.name] ?? { ion: 'ellipse', emoji: '•' });
          const press = () => {
            const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (curName !== route.name && !e.defaultPrevented) navigation.navigate(route.name, route.params);
          };
          const block = look === 'block' && on;
          const color = block ? C.onAccent : on ? C.accentInk : C.mute;
          const filled = on && C.icon !== 'line';
          const showLabel = labels && look !== 'dot';
          return (
            <Pressable
              key={route.key}
              onPress={press}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label}
              testID={options.tabBarButtonTestID ?? `tab-${route.name}`}
              style={[
                { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 4, marginHorizontal: 2 },
                look === 'top' && { paddingTop: 9, borderTopWidth: 3, borderTopColor: on ? C.accent : 'transparent' },
                pill && on && { backgroundColor: mix(C.card, C.accent, 0.14), borderRadius: 18 },
                block && { backgroundColor: C.accent, borderRadius: Math.max(8, Math.round(C.radius * 0.6)) },
              ]}
            >
              <View>
                {C.icon === 'emoji' ? (
                  <Text style={{ fontSize: 20, opacity: on ? 1 : 0.6 }}>{ic.emoji}</Text>
                ) : (
                  <Ionicons name={(filled ? ic.ion : `${ic.ion}-outline`) as IonName} size={24} color={color} />
                )}
                {badge != null ? (
                  <View style={{ position: 'absolute', top: -4, right: -10, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: C.spent, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{badge}</Text>
                  </View>
                ) : null}
              </View>
              {showLabel ? <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color }}>{label}</Text> : null}
              {look === 'dot' ? <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 3, backgroundColor: on ? C.accent : 'transparent' }} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
