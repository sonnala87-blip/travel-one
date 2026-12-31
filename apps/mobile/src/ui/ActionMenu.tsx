/** 화면 아래에서 올라오는 메뉴 (⋯ 버튼). 자주 안 쓰는 일을 모아 둔다. */
import React from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBackHandler } from '../backNav';
import { C } from './theme';
import { useHeadInk } from './headInk';
import { Sub, s } from './kit';

export interface MenuItem {
  icon: string;
  title: string;
  text?: string;
  danger?: boolean;
  onPress: () => void;
  testID?: string;
}

export function DotsButton({ onPress, label, testID, color }: { onPress: () => void; label: string; testID?: string; color?: string }) {
  const ink = useHeadInk();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} testID={testID} style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
      <Ionicons name="ellipsis-horizontal" size={24} color={color ?? ink ?? C.ink} />
    </Pressable>
  );
}

export function ActionMenu({ open, title, items, onClose }: { open: boolean; title?: string; items: MenuItem[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  useBackHandler(open, onClose);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable onPress={onClose} accessibilityLabel="메뉴 닫기" testID="menu-close" style={{ flex: 1, backgroundColor: 'rgba(20,14,8,0.45)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 18, paddingBottom: insets.bottom + 14 }}>
          {title ? <Text style={[s.h, { marginBottom: 4 }]}>{title}</Text> : null}
          {items.map((i, k) => (
            <Pressable key={i.title} onPress={() => (onClose(), i.onPress())} accessibilityRole="button" testID={i.testID} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 58, paddingVertical: 8, borderTopWidth: k ? 1 : 0, borderTopColor: C.line, opacity: pressed ? 0.6 : 1 })}>
              <Ionicons name={i.icon as React.ComponentProps<typeof Ionicons>['name']} size={22} color={i.danger ? C.spent : C.ink} />
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontWeight: '600' }, i.danger && { color: C.spent }]}>{i.title}</Text>
                {i.text ? <Sub>{i.text}</Sub> : null}
              </View>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
