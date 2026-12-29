/**
 * 날짜 고르기: 누르면 달력이 뜬다. 위의 '2026년 ▾'을 누르면 연도, '12월 ▾'을 누르면 월을 고르고,
 * 월까지 고르면 그 달 달력에서 날짜를 누른다. 값은 'YYYY-MM-DD'.
 */
import React, { useCallback, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { isIsoDate } from '@travel-one/core';
import { useBackHandler } from '../backNav';
import { Ico, s } from './kit';
import { C } from './theme';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** '2026년 12월 10일 (목)' */
export function dateLabel(v: string): string {
  if (!isIsoDate(v)) return '';
  const [y, m, d] = v.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일 (${WD[weekday(y, m, d)]})`;
}

/** 칸에 보이는 날짜: 앞뒤 1년 안이면 연도를 빼서 요일까지 다 보이게 한다. */
function shortDate(v: string): string {
  const text = dateLabel(v);
  return text && Math.abs(Date.parse(v) - Date.now()) < 330 * 86_400_000 ? text.replace(/^\d+년\s*/, '') : text;
}

type Step = 'year' | 'month' | 'day';

export function DateField({ label, value, onChange, min, testID, placeholder = '날짜 고르기' }: { label: string; value: string; onChange: (v: string) => void; min?: string; testID?: string; placeholder?: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const base = isIsoDate(value) ? value : isIsoDate(min ?? '') ? min! : today;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('day');
  const [y, setY] = useState(Number(base.slice(0, 4)));
  const [m, setM] = useState(Number(base.slice(5, 7)));

  const show = () => {
    const b = isIsoDate(value) ? value : isIsoDate(min ?? '') ? min! : today;
    setY(Number(b.slice(0, 4)));
    setM(Number(b.slice(5, 7)));
    // 아직 날짜가 없으면 연도 → 월 → 달력 순서로
    setStep(isIsoDate(value) ? 'day' : 'year');
    setOpen(true);
  };
  const close = useCallback(() => setOpen(false), []);
  const back = useCallback(() => (step === 'day' ? setOpen(false) : setStep(step === 'month' ? 'year' : 'day')), [step]);
  useBackHandler(open, back);

  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 8 }, (_, i) => thisYear - 1 + i);
  const minY = min && isIsoDate(min) ? Number(min.slice(0, 4)) : 0;
  const minYM = min && isIsoDate(min) ? min.slice(0, 7) : '';

  const first = weekday(y, m, 1);
  const n = daysIn(y, m);
  const cells: Array<number | null> = [...Array.from({ length: first }, () => null), ...Array.from({ length: n }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  const prevMonth = () => (m === 1 ? (setY(y - 1), setM(12)) : setM(m - 1));
  const nextMonth = () => (m === 12 ? (setY(y + 1), setM(1)) : setM(m + 1));

  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable onPress={show} accessibilityRole="button" accessibilityLabel={`${label} ${dateLabel(value) || '고르기'}`} testID={testID} style={[s.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
        <Text style={{ fontSize: 15, color: isIsoDate(value) ? C.ink : C.placeholder, flexShrink: 1 }} numberOfLines={1}>
          {shortDate(value) || placeholder}
        </Text>
        <Ico name="cal" size={18} color={C.mute} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={back}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }} onPress={close}>
          <Pressable onPress={() => {}} style={{ backgroundColor: C.card, borderRadius: 16, padding: 16, width: '100%', maxWidth: 380, alignSelf: 'center' }} testID="date-picker">
            <Text style={[s.sub, { marginBottom: 6 }]}>{label}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <HeadBtn text={`${y}년 ▾`} on={step === 'year'} onPress={() => setStep('year')} testID="date-year" />
              <HeadBtn text={`${m}월 ▾`} on={step === 'month'} onPress={() => setStep('month')} testID="date-month" />
              <View style={{ flex: 1 }} />
              {step === 'day' ? (
                <>
                  <NavBtn text="‹" onPress={prevMonth} label="이전 달" />
                  <NavBtn text="›" onPress={nextMonth} label="다음 달" />
                </>
              ) : null}
            </View>

            {step === 'year' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
                {years.map((yy) => (
                  <Cell key={yy} text={`${yy}년`} on={yy === y} disabled={yy < minY} wide onPress={() => (setY(yy), setStep('month'))} testID={`date-y-${yy}`} />
                ))}
              </View>
            ) : null}

            {step === 'month' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((mm) => (
                  <Cell key={mm} text={`${mm}월`} on={mm === m} disabled={!!minYM && `${y}-${pad(mm)}` < minYM} wide onPress={() => (setM(mm), setStep('day'))} testID={`date-m-${mm}`} />
                ))}
              </View>
            ) : null}

            {step === 'day' ? (
              <View style={{ marginTop: 12 }}>
                <View style={{ flexDirection: 'row' }}>
                  {WD.map((w, i) => (
                    <Text key={w} style={{ flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '700', color: i === 0 ? C.spent : i === 6 ? C.accent : C.mute }}>
                      {w}
                    </Text>
                  ))}
                </View>
                {Array.from({ length: cells.length / 7 }, (_, r) => (
                  <View key={r} style={{ flexDirection: 'row', marginTop: 4 }}>
                    {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
                      if (!d) return <View key={i} style={{ flex: 1, height: 40 }} />;
                      const v = iso(y, m, d);
                      const sel = v === value;
                      const off = !!min && isIsoDate(min) && v < min;
                      return (
                        <Pressable key={i} disabled={off} onPress={() => (onChange(v), setOpen(false))} accessibilityRole="button" accessibilityLabel={dateLabel(v)} testID={`date-d-${d}`} style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: sel ? C.sel : v === today ? C.soft : 'transparent', opacity: off ? 0.3 : 1 }}>
                          <Text style={{ fontSize: 15, fontWeight: sel ? '800' : '500', color: sel ? C.onSel : i === 0 ? C.spent : i === 6 ? C.accent : C.ink }}>{d}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            ) : null}

            <Pressable onPress={close} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-end', marginTop: 12, paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={{ color: C.mute, fontWeight: '700' }}>닫기</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function HeadBtn({ text, on, onPress, testID }: { text: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: on ? C.sel : C.line, backgroundColor: on ? C.sel : C.card }}>
      <Text style={{ fontWeight: '800', fontSize: 16, color: on ? C.onSel : C.ink }}>{text}</Text>
    </Pressable>
  );
}

function NavBtn({ text, onPress, label }: { text: string; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: C.soft }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: C.ink, marginTop: -2 }}>{text}</Text>
    </Pressable>
  );
}

function Cell({ text, on, disabled, onPress, wide, testID }: { text: string; on: boolean; disabled?: boolean; onPress: () => void; wide?: boolean; testID?: string }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button" testID={testID} style={{ width: wide ? '22%' : undefined, flexGrow: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: on ? C.sel : C.line, backgroundColor: on ? C.sel : C.card, opacity: disabled ? 0.3 : 1 }}>
      <Text style={{ fontWeight: '700', color: on ? C.onSel : C.ink }}>{text}</Text>
    </Pressable>
  );
}
