/** S-02 예산 설정 */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { DEFAULT_CATEGORIES } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Banner, Button, Card, Field, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { DailyCalendar } from './DailyCalendar';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;
const str = (n: number) => (n ? String(n) : '');

export function BudgetScreen() {
  const { ledger: l, refresh, showToast } = useApp();
  const b = l.budget;
  const [total, setTotal] = useState(str(b.total));
  const [reserve, setReserve] = useState(str(b.reserve));
  const [daily, setDaily] = useState(str(b.defaultDaily));
  const cats = [...new Set([...DEFAULT_CATEGORIES, ...Object.keys(b.categories)])];
  const [catVals, setCatVals] = useState<Record<string, string>>(() => Object.fromEntries(cats.map((c) => [c, str(b.categories[c] ?? 0)])));

  const catSum = cats.reduce((a, c) => a + num(catVals[c] ?? ''), 0);
  const t = num(total);
  const over = catSum > t;
  const dailyTotal = num(daily) * l.trip.days;

  const save = () => {
    l.setBudget({
      total: t,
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
        <H>전체 예산</H>
        <Field label="여행 전체 예산 (원)" value={total} onChangeText={setTotal} keyboardType="number-pad" testID="budget-total" />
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
