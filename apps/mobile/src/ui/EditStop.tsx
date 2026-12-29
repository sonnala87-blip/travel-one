/**
 * 코스 한 곳 고치기: 다른 일정으로 변경(선택) · 다른 일정으로 변경(셀프) · 삭제.
 * 선택은 같은 종류(식사면 맛집, 아니면 명소)를 가까운 순으로 보여 주고 고르게 한다.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import type { CourseStop, Place, StopEdit } from '@travel-one/core';
import { useBackHandler } from '../backNav';
import { priceText, won } from '../format';
import { Button, Field, Row, Sub, s } from './kit';
import { C } from './theme';
import { useModalInsets } from './modalInsets';

export interface EditTarget {
  stop: CourseStop;
  day: number;
  index: number;
  label: string;
  alternatives: Place[];
}

type Mode = 'menu' | 'pick' | 'self' | 'delete';

export function EditStopSheet({ target, onClose, onApply }: { target: EditTarget | null; onClose: () => void; onApply: (edit: StopEdit) => void }) {
  const [mode, setMode] = useState<Mode>('menu');
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('');
  const [cost, setCost] = useState('');
  const inset = useModalInsets();
  useEffect(() => {
    if (!target) return;
    setMode('menu');
    setName('');
    setMinutes('');
    setCost('');
  }, [target]);
  // 뒤로: 하위 화면이면 메뉴로, 메뉴면 닫기
  const back = useCallback(() => (mode === 'menu' ? onClose() : setMode('menu')), [mode, onClose]);
  useBackHandler(!!target, back);
  if (!target) return null;
  const st = target.stop;
  const apply = (e: StopEdit) => {
    onApply(e);
    onClose();
  };
  const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={back}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} accessibilityLabel="닫기" />
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, paddingBottom: 20 + inset.bottom, maxHeight: '80%' }} testID="edit-sheet">
        <Row style={{ marginBottom: 8 }}>
          <Pressable onPress={back} hitSlop={10} accessibilityRole="button" testID="edit-back" style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: C.soft }}>
            <Text style={{ fontWeight: '800' }}>{mode === 'menu' ? '닫기' : '‹ 뒤로'}</Text>
          </Pressable>
          <Sub>{target.label}</Sub>
        </Row>
        <Text style={[s.body, { fontWeight: '800', fontSize: 17 }]}>
          {st.start} {st.emoji} {st.name}
        </Text>

        {mode === 'menu' ? (
          <View style={{ gap: 8, marginTop: 14 }}>
            <Button title="🔁 다른 일정으로 변경 (선택)" onPress={() => setMode('pick')} testID="edit-pick" />
            <Button kind="secondary" title="✏️ 다른 일정으로 변경 (셀프)" onPress={() => setMode('self')} testID="edit-self" />
            <Button kind="danger" title="🗑 삭제" onPress={() => setMode('delete')} testID="edit-delete" />
          </View>
        ) : null}

        {mode === 'pick' ? (
          <ScrollView style={{ marginTop: 10 }}>
            <Sub>{st.meal ? '근처 다른 맛집' : '근처 다른 명소'}이에요. 고르면 이 시간에 들어가요.</Sub>
            {target.alternatives.length === 0 ? <Sub style={{ marginTop: 8 }}>바꿀 만한 곳이 더 없어요. 셀프로 직접 넣어 주세요.</Sub> : null}
            {target.alternatives.map((p, i) => (
              <Pressable key={p.id} onPress={() => apply({ type: 'replace', place: p })} accessibilityRole="button" testID={`edit-alt-${i}`} style={({ pressed }) => ({ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, marginTop: 8, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: pressed ? C.soft2 : C.card })}>
                <Text style={{ fontSize: 24 }}>{p.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '700' }]}>{p.name}</Text>
                  <Sub>{[p.area, p.note, p.rating ? `★ ${p.rating}` : '', p.hours ? `🕘 ${p.hours}` : '', priceText(p.cost, p.costUnknown)].filter(Boolean).join(' · ')}</Sub>
                </View>
                <Text style={{ color: C.accent, fontWeight: '800' }}>선택</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {mode === 'self' ? (
          <View style={{ marginTop: 12 }}>
            <Field label="무엇을 할까요?" value={name} onChangeText={setName} placeholder="예: 친구 만나기, 호텔 스파" testID="edit-name" />
            <Row style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field label="머무는 시간 (분)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" placeholder="90" testID="edit-minutes" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="1인 비용 (원)" value={cost} onChangeText={setCost} keyboardType="number-pad" placeholder="0" testID="edit-cost" />
              </View>
            </Row>
            <Button title="이 일정으로 바꾸기" disabled={!name.trim()} onPress={() => apply({ type: 'custom', name, minutes: num(minutes) || undefined, cost: num(cost) })} testID="edit-self-save" />
          </View>
        ) : null}

        {mode === 'delete' ? (
          <View style={{ marginTop: 14, gap: 8 }}>
            <Text style={[s.body, { color: C.spent, fontWeight: '700' }]}>이 일정을 코스에서 뺄까요? 다음 곳으로 가는 길은 다시 계산해요.</Text>
            <Button kind="danger" title="삭제" onPress={() => apply({ type: 'delete' })} testID="edit-delete-confirm" />
            <Button kind="ghost" title="취소" onPress={() => setMode('menu')} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
