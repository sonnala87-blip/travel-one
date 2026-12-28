import React from 'react';
import { Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CoachSpot } from './Coach';
import { C } from './theme';

/** 오른쪽 위 내 메뉴 (예전 '더보기' 탭): 계정·설정·지갑·보고서 등. */
export function MenuButton({ scope, light }: { scope?: string; light?: boolean }) {
  const nav = useNavigation();
  return (
    <CoachSpot id="menu" scope={scope}>
      <Pressable
        onPress={() => (nav.navigate as unknown as (n: string) => void)('More')}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="내 메뉴 (더보기)"
        testID="header-menu"
        style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: light ? 'rgba(0,0,0,0.25)' : 'transparent', borderWidth: light ? 1.5 : 0, borderColor: 'rgba(255,255,255,0.8)' }}
      >
        <Ionicons name="person-circle-outline" size={light ? 22 : 28} color={light ? '#fff' : C.ink} />
      </Pressable>
    </CoachSpot>
  );
}
