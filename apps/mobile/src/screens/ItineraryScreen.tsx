/** 일정 관리: 날짜별 일정과 예상 비용 (남은 일정 비용이 예산 계산에 들어간다) */
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DEFAULT_CATEGORIES } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Button, Card, Empty, Field, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;

function Pick({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: on ? C.ink : '#eef1f5' }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

export function ItineraryScreen() {
  const { ledger: l, refresh } = useApp();
  const days = l.trip.days;
  const [day, setDay] = useState(Math.min(l.today, days - 1));
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('관광');
  const [cost, setCost] = useState('');
  const [altTitle, setAltTitle] = useState('');
  const [altCost, setAltCost] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => void) => {
    setError(null);
    try {
      fn();
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const reset = () => {
    setTitle('');
    setCost('');
    setAltTitle('');
    setAltCost('');
    setEditing(null);
  };

  const save = () =>
    run(() => {
      const alternative = altTitle.trim() ? { title: altTitle.trim(), estimatedCost: num(altCost) } : undefined;
      if (editing) l.updateItineraryItem(editing, { day, title: title.trim(), category: cat, estimatedCost: num(cost), alternative });
      else l.addItineraryItem({ day, title, category: cat, estimatedCost: num(cost), alternative });
      reset();
    });

  const total = l.itinerary.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);

  return (
    <Screen>
      <Card>
        <H>{editing ? '일정 고치기' : '일정 추가'}</H>
        <Text style={s.label}>며칠째</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {Array.from({ length: days }, (_, d) => (
            <Pick key={d} label={`${d + 1}일차 ${l.dayIso(d).slice(5).replace('-', '/')}`} on={day === d} onPress={() => setDay(d)} testID={`itin-day-${d}`} />
          ))}
        </View>
        <Field label="무엇을 해요" value={title} onChangeText={setTitle} placeholder="예: 팀랩 입장" testID="itin-title" />
        <Text style={s.label}>카테고리</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {DEFAULT_CATEGORIES.map((c) => (
            <Pick key={c} label={c} on={cat === c} onPress={() => setCat(c)} />
          ))}
        </View>
        <Field label="예상 비용 (원)" value={cost} onChangeText={setCost} keyboardType="number-pad" placeholder="0" testID="itin-cost" />
        <Field label="아낄 때 대체안 (있으면)" value={altTitle} onChangeText={setAltTitle} placeholder="예: 무료 전망대" />
        {altTitle.trim() ? <Field label="대체안 비용 (원)" value={altCost} onChangeText={setAltCost} keyboardType="number-pad" placeholder="0" /> : null}
        <Sub>대체안을 적어 두면 예산이 모자랄 때 ‘일정 재설계’가 바꿀 후보로 써요.</Sub>
        <Row style={{ gap: 8, marginTop: 10 }}>
          <View style={{ flex: 1 }}>
            <Button title={editing ? '저장' : '추가'} onPress={save} disabled={!title.trim()} testID="itin-save" />
          </View>
          {editing ? (
            <View style={{ flex: 1 }}>
              <Button kind="ghost" title="취소" onPress={reset} />
            </View>
          ) : null}
        </Row>
        {error ? <Sub style={{ color: C.spent, marginTop: 6 }}>{error}</Sub> : null}
      </Card>

      <Card>
        <Row>
          <H>날짜별 일정</H>
          <Sub>아직 안 낸 비용 {won(total)}</Sub>
        </Row>
        {l.itinerary.length === 0 ? <Empty text="아직 일정이 없어요" /> : null}
        {Array.from({ length: days }, (_, d) => {
          const items = l.itinerary.filter((i) => i.day === d);
          if (!items.length) return null;
          return (
            <View key={d} style={{ marginTop: 10 }}>
              <Text style={[s.label, { marginBottom: 4 }]}>
                {d + 1}일차 · {l.dayIso(d).slice(5).replace('-', '/')}
              </Text>
              {items.map((i) => (
                <View key={i.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8 }} testID="itin-item">
                  <Row>
                    <Text style={[s.body, { flex: 1, fontWeight: '700' }, i.isPaid && { color: C.mute }]}>
                      {i.title}
                      {i.original ? ' (재설계로 바뀜)' : ''}
                    </Text>
                    <Text style={[s.body, s.num]}>{i.isPaid ? '낸 돈' : won(i.estimatedCost)}</Text>
                  </Row>
                  <Sub>
                    {i.category}
                    {i.alternative ? ` · 대체안: ${i.alternative.title} ${won(i.alternative.estimatedCost)}` : ''}
                  </Sub>
                  <Toggle label="꼭 할 일정 (재설계에서 안 바꿈)" value={i.isUserLocked} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isUserLocked: v }))} />
                  <Toggle label="이미 냄" value={i.isPaid} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isPaid: v }))} />
                  <Row style={{ justifyContent: 'flex-end', gap: 8 }}>
                    <Button
                      small
                      kind="ghost"
                      title="고치기"
                      onPress={() => {
                        setEditing(i.id);
                        setDay(i.day);
                        setTitle(i.title);
                        setCat(i.category);
                        setCost(String(i.estimatedCost));
                        setAltTitle(i.alternative?.title ?? '');
                        setAltCost(i.alternative ? String(i.alternative.estimatedCost) : '');
                      }}
                    />
                    <Button small kind="ghost" title="삭제" onPress={() => run(() => l.removeItineraryItem(i.id))} />
                  </Row>
                </View>
              ))}
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}
