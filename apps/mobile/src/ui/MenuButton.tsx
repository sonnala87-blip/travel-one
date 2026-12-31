import React from 'react';
import { Pressable, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CoachSpot } from './Coach';
import { C } from './theme';
import { useHeadInk } from './headInk';

/** 오른쪽 위 내 메뉴 (예전 '더보기' 탭): 계정·설정·지갑·보고서 등. */
export function MenuButton({ scope, light, label }: { scope?: string; light?: boolean; /** 아이콘 옆 글 */ label?: string }) {
  const ink = useHeadInk() ?? C.ink;
  const nav = useNavigation();
  return (
    <CoachSpot id="menu" scope={scope}>
      <Pressable
        onPress={() => (nav.navigate as unknown as (n: string) => void)('More')}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="내 메뉴 (더보기)"
        testID="header-menu"
        style={{ ...(label ? { flexDirection: 'row', gap: 8, paddingHorizontal: 10, minHeight: 44 } : { width: 40, height: 40, marginRight: 6 }), borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: light ? 'rgba(0,0,0,0.25)' : 'transparent', borderWidth: light ? 1.5 : 0, borderColor: 'rgba(255,255,255,0.8)' }}
      >
        <Ionicons name="person-outline" size={light ? 20 : 24} color={light ? '#fff' : ink} />
        {label ? <Text style={{ color: ink, fontSize: Math.round(15 * C.font), fontWeight: '500' }}>{label}</Text> : null}
      </Pressable>
    </CoachSpot>
  );
}
