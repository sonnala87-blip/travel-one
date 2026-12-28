/** 날짜별 예산 달력: 하루 예산과 쓴 돈을 달력으로 보고, 날짜마다 예산을 따로 정한다 (예산 화면 위). */
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { DailyPlanDay } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Button, Card, Field, H, Row, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const short = (v: number) => (v >= 10_000 ? `${Math.round(v / 1000) / 10}만` : v >= 1000 ? `${Math.round(v / 1000)}천` : v > 0 ? `${v}` : '');
const TONE: Record<DailyPlanDay['level'], { bg: string; fg: string }> = {
  ok: { bg: C.okBg, fg: C.free },
  warn: { bg: C.reviewBg, fg: (C.dark ? '#f3c260' : '#8a5a00') },
  over: { bg: C.warnBg, fg: C.spent },
  none: { bg: C.soft, fg: C.mute },
};

export function DailyCalendar() {
  const { ledger: l, refresh, showToast } = useApp();
  const plan = l.dailyPlan();
  const [sel, setSel] = useState(() => Math.min(l.today, plan.length - 1));
  const [val, setVal] = useState('');
  const d = plan[sel];
  if (!d) return null;

  const lead = new Date(`${plan[0].date}T00:00:00Z`).getUTCDay();
  const cells: Array<DailyPlanDay | null> = [...Array(lead).fill(null), ...plan];
  while (cells.length % 7) cells.push(null);

  const pick = (i: number) => {
    setSel(i);
    setVal('');
  };
  const save = (amount: number | null) => {
    l.setDailyBudget(d.date, amount);
    setVal('');
    refresh();
    showToast({ text: amount == null ? `${d.date.slice(5)} 예산을 기본값으로 되돌렸어요` : `${d.date.slice(5)} 예산을 ${won(amount)}으로 정했어요` });
  };
  const n = Number(val.replace(/[^\d]/g, ''));

  return (
    <Card>
      <H>날짜별 예산</H>
      <View style={{ flexDirection: 'row', marginTop: 4 }}>
        {WEEK.map((w, i) => (
          <Text key={w} style={[s.label, { flex: 1, textAlign: 'center', color: i === 0 ? C.spent : i === 6 ? C.accent : C.mute }]}>
            {w}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
          {cells.slice(r * 7, r * 7 + 7).map((c, i) =>
            c ? (
              <Pressable
                key={c.date}
                onPress={() => pick(c.day)}
                testID={`cal-${c.date}`}
                accessibilityLabel={`${c.date} 예산 ${won(c.limit)}, 쓴 돈 ${won(c.spent)}`}
                style={{ flex: 1, minHeight: 54, borderRadius: 8, padding: 4, backgroundColor: c.when === 'future' && !c.spent ? C.soft2 : TONE[c.level].bg, borderWidth: c.day === sel ? 2 : c.when === 'today' ? 1 : 0, borderColor: c.day === sel ? C.btn : C.accent }}
              >
                <Text style={[s.body, { fontSize: 13, fontWeight: c.when === 'today' ? '700' : '500' }]}>
                  {Number(c.date.slice(8))}
                  {c.custom ? '•' : ''}
                </Text>
                <Text style={{ fontSize: 11, color: TONE[c.level].fg }} numberOfLines={1}>
                  {short(c.spent)}
                </Text>
                {c.planned ? (
                  <Text style={{ fontSize: 10, color: C.mute }} numberOfLines={1}>
                    +{short(c.planned)}
                  </Text>
                ) : null}
              </Pressable>
            ) : (
              <View key={`e${r}-${i}`} style={{ flex: 1 }} />
            ),
          )}
        </View>
      ))}
      <Sub style={{ marginTop: 6 }}>칸 안의 위 숫자는 쓴 돈, +는 아직 안 낸 일정 예상 비용이에요. •는 따로 정한 예산.</Sub>

      <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 10, paddingTop: 10, gap: 6 }}>
        <Row>
          <Text style={[s.body, { fontWeight: '700' }]}>
            {d.day + 1}일차 · {d.date.slice(5).replace('-', '/')}
            {d.when === 'today' ? ' (오늘)' : ''}
          </Text>
          <Text style={[s.body, s.num, { color: TONE[d.level].fg }]} testID="cal-spent">
            {won(d.spent)} / {won(d.limit)}
          </Text>
        </Row>
        {d.planned ? <Sub>남은 일정 예상 비용 {won(d.planned)}</Sub> : null}
        <Sub>{d.custom ? '이 날만 따로 정한 예산이에요' : `하루 기본 예산 ${won(l.budget.defaultDaily)}을 쓰고 있어요`}</Sub>
        <Row style={{ gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field label="이 날 예산 (원)" value={val} onChangeText={setVal} keyboardType="number-pad" placeholder={String(d.limit)} testID="cal-amount" />
          </View>
        </Row>
        <Row style={{ gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button title="이 날 예산 저장" onPress={() => save(n)} disabled={!val.trim()} testID="cal-save" />
          </View>
          {d.custom ? (
            <View style={{ flex: 1 }}>
              <Button kind="secondary" title="기본값으로" onPress={() => save(null)} testID="cal-reset" />
            </View>
          ) : null}
        </Row>
      </View>
    </Card>
  );
}
