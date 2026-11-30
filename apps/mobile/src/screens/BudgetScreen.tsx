/** S-02 예산 설정 */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { DEFAULT_CATEGORIES, personalShare } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Banner, Button, Card, Field, H, Row, Screen, Segmented, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { DailyCalendar } from './DailyCalendar';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;
const str = (n: number) => (n ? String(n) : '');

export function BudgetScreen() {
  const { ledger: l, refresh, showToast } = useApp();
  const b = l.budget;
  const people = l.trip.members.length;
  const [mode, setMode] = useState<'personal' | 'group'>(b.entry?.mode ?? 'personal');
  // 전체 예산으로 넣었으면 그때 금액을 보여 준다 (인원이 바뀌었으면 지금 인원으로 다시 나눈다)
  const [total, setTotal] = useState(str(b.entry?.mode === 'group' ? b.entry.amount : b.total));
  const [reserve, setReserve] = useState(str(b.reserve));
  const [daily, setDaily] = useState(str(b.defaultDaily));
  const cats = [...new Set([...DEFAULT_CATEGORIES, ...Object.keys(b.categories)])];
  const [catVals, setCatVals] = useState<Record<string, string>>(() => Object.fromEntries(cats.map((c) => [c, str(b.categories[c] ?? 0)])));

  const catSum = cats.reduce((a, c) => a + num(catVals[c] ?? ''), 0);
  const t = personalShare(num(total), mode, people);
  const switchMode = (m: 'personal' | 'group') => {
    if (m === mode) return;
    const v = num(total);
    if (v) setTotal(str(m === 'group' ? v * people : personalShare(v, 'group', people)));
    setMode(m);
  };
  const over = catSum > t;
  const dailyTotal = num(daily) * l.trip.days;

  const save = () => {
    l.setBudget({
      total: t,
      entry: { mode, amount: num(total), members: people },
      reserve: num(reserve),
      defaultDaily: num(daily),
      categories: Object.fromEntries(cats.map((c) => [c, num(catVals[c] ?? '')])),
    });
    refresh();
    showToast({ text: '예산을 저장했어요' });
  };

  return (
    <Screen>
      <Card>
        <H>여행 예산</H>
        <Segmented
          options={[
            { value: 'personal', label: '개인 예산 (내 몫)' },
            { value: 'group', label: '전체 예산 (일행 합계)' },
          ]}
          value={mode}
          onChange={switchMode}
        />
        <View style={{ height: 10 }} />
        <Field label={mode === 'group' ? `일행 ${people}명 전체 예산 (원)` : '내 여행 예산 (원)'} value={total} onChangeText={setTotal} keyboardType="number-pad" testID="budget-total" />
        {mode === 'group' ? (
          <Sub>
            {people}명이 나누면 1인당 {won(t)}이에요. 남은 돈·카테고리 예산은 내 몫 기준이에요.
          </Sub>
        ) : null}
        <View style={{ height: 10 }} />
        <Field label="비상금 (원) · 남은 예산 계산에서 따로 빼둬요" value={reserve} onChangeText={setReserve} keyboardType="number-pad" />
        <View style={{ height: 10 }} />
        <Field label="하루 기본 예산 (원)" value={daily} onChangeText={setDaily} keyboardType="number-pad" />
        <Sub style={{ marginTop: 6 }}>
          {l.trip.days}일 × {won(num(daily))} = {won(dailyTotal)}
        </Sub>
      </Card>
      <Card>
        <H>카테고리별 예산</H>
        {cats.map((c) => (
          <Row key={c} style={{ paddingVertical: 4, gap: 12 }}>
            <Text style={[s.body, { width: 64 }]}>{c}</Text>
            <View style={{ flex: 1 }}>
              <Field label="" value={catVals[c] ?? ''} onChangeText={(v) => setCatVals((p) => ({ ...p, [c]: v }))} keyboardType="number-pad" placeholder="0" />
            </View>
          </Row>
        ))}
        <Row style={{ marginTop: 8 }}>
          <Sub>카테고리 합계</Sub>
          <Text style={[s.body, s.num, over && { color: C.spent }]}>
            {won(catSum)} / {won(t)}
          </Text>
        </Row>
      </Card>
      {over ? <Banner text={`카테고리 합계가 전체 예산보다 ${won(catSum - t)} 많아요. 줄여야 저장할 수 있어요`} /> : null}
      <Button title="저장" onPress={save} disabled={over || !t} testID="save-budget" />
      <DailyCalendar />
    </Screen>
  );
}
