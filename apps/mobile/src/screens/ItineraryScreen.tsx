/** 일정 탭: 도시 경로와 날짜 → 시간 순 일정, 예상 비용 (남은 일정 비용이 예산 계산에 들어간다) */
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DEFAULT_CATEGORIES, stopForDay, transferOnDay, type ItineraryItem } from '@travel-one/core';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import type { Nav } from '../navigation';
import { won } from '../format';
import { Button, Card, Empty, Field, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';
import { CoachSpot } from '../ui/Coach';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;
const TRANSPORTS = ['도보', '지하철', '버스', '택시', '기차', '항공', '페리', '렌터카'];

const TRANSPORT_ICON: Array<[RegExp, string]> = [
  [/도보|걸어/, '🚶'],
  [/지하철|전철|메트로|유리카모메/, '🚇'],
  [/버스|리무진/, '🚌'],
  [/택시|우버|그랩/, '🚕'],
  [/기차|열차|신칸센|KTX|철도/, '🚆'],
  [/항공|비행/, '✈️'],
  [/페리|배|보트/, '⛴️'],
  [/렌터카|자동차|운전/, '🚗'],
];

/** 일정 한 줄 설명: 장소 · 이동 수단 · 카테고리. */
export function itineraryMeta(i: ItineraryItem): string {
  const icon = i.transport ? (TRANSPORT_ICON.find(([re]) => re.test(i.transport as string))?.[1] ?? '🧭') : '';
  return [i.place ? `📍 ${i.place}` : '', i.transport ? `${icon} ${i.transport}` : '', i.category].filter(Boolean).join(' · ');
}

function Pick({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: on ? C.ink : '#eef1f5' }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

type FormAt = { day: number; editing: string | null; where: 'top' | number | string };

export function ItineraryScreen() {
  const { ledger: l, refresh } = useApp();
  const nav = useNavigation<Nav>();
  const days = l.trip.days;
  const [form, setForm] = useState<FormAt | null>(null);
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState('관광');
  const [cost, setCost] = useState('');
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const [transport, setTransport] = useState('');
  const [altTitle, setAltTitle] = useState('');
  const [altCost, setAltCost] = useState('');
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => void) => {
    setError(null);
    try {
      fn();
      refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const fill = (i?: ItineraryItem) => {
    setTitle(i?.title ?? '');
    setCat(i?.category ?? '관광');
    setCost(i ? String(i.estimatedCost || '') : '');
    setTime(i?.time ?? '');
    setPlace(i?.place ?? '');
    setTransport(i?.transport ?? '');
    setAltTitle(i?.alternative?.title ?? '');
    setAltCost(i?.alternative ? String(i.alternative.estimatedCost) : '');
    setError(null);
  };
  const openAdd = (day: number, where: FormAt['where']) => {
    fill();
    setForm({ day, editing: null, where });
  };
  const openEdit = (i: ItineraryItem) => {
    fill(i);
    setForm({ day: i.day, editing: i.id, where: i.id });
  };
  const close = () => {
    setForm(null);
    setError(null);
  };

  const save = () => {
    if (!form) return;
    const alternative = altTitle.trim() ? { title: altTitle.trim(), estimatedCost: num(altCost) } : undefined;
    const input = { day: form.day, title: title.trim(), category: cat, estimatedCost: num(cost), alternative, time: time.trim(), place, transport };
    if (run(() => (form.editing ? l.updateItineraryItem(form.editing, input) : l.addItineraryItem(input)))) close();
  };

  const total = l.itinerary.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);
  const timeline = l.timeline();
  const cityOf = (d: number) => stopForDay(l.trip, d)?.city;
  const stops = l.trip.stops ?? [];
  const startDay = Math.min(Math.max(0, l.today), days - 1);

  const formCard = form ? (
    <View style={{ backgroundColor: '#f7f8fa', borderRadius: 10, padding: 12, marginTop: 8, borderWidth: 1, borderColor: C.line }} testID="itin-form">
      <Text style={[s.body, { fontWeight: '800', marginBottom: 8 }]}>{form.editing ? '일정 고치기' : '일정 추가'}</Text>
      <Text style={s.label}>며칠째</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {Array.from({ length: days }, (_, d) => (
          <Pick key={d} label={`${d + 1}일차 ${l.dayIso(d).slice(5).replace('-', '/')}${cityOf(d) ? ` ${cityOf(d)}` : ''}`} on={form.day === d} onPress={() => setForm({ ...form, day: d })} testID={`itin-day-${d}`} />
        ))}
      </View>
      <Row style={{ gap: 10, alignItems: 'flex-start' }}>
        <View style={{ width: 96 }}>
          <Field label="몇 시" value={time} onChangeText={setTime} placeholder="09:30" keyboardType="numbers-and-punctuation" autoCapitalize="none" testID="itin-time" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="무엇을 해요" value={title} onChangeText={setTitle} placeholder="예: 팀랩 입장" testID="itin-title" />
        </View>
      </Row>
      <Field label="어디서" value={place} onChangeText={setPlace} placeholder={cityOf(form.day) ? `예: ${cityOf(form.day)} 시내, 역 이름` : '예: 시부야역'} testID="itin-place" />
      <Text style={s.label}>어떻게 가요</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {TRANSPORTS.map((t) => (
          <Pick key={t} label={t} on={transport === t} onPress={() => setTransport(transport === t ? '' : t)} testID={`itin-tr-${t}`} />
        ))}
      </View>
      {!TRANSPORTS.includes(transport) ? <Field label="다른 이동 수단 (직접 입력)" value={transport} onChangeText={setTransport} placeholder="예: 신칸센, 공항철도" testID="itin-transport" /> : null}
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
          <Button title={form.editing ? '저장' : '추가'} onPress={save} disabled={!title.trim()} testID="itin-save" />
        </View>
        <View style={{ flex: 1 }}>
          <Button kind="ghost" title="취소" onPress={close} testID="itin-cancel" />
        </View>
      </Row>
      {error ? <Sub style={{ color: C.spent, marginTop: 6 }}>{error}</Sub> : null}
    </View>
  ) : null;

  return (
    <Screen>
      <Card>
        <Row>
          <H>{l.trip.name}</H>
          <Sub>아직 안 낸 비용 {won(total)}</Sub>
        </Row>
        {stops.length ? (
          <Sub>
            {stops.map((x) => `${l.dayIso(x.startDay).slice(5).replace('-', '/')} ${x.city}${x.nights ? ` ${x.nights}박` : ''}`).join(' → ')}
          </Sub>
        ) : (
          <Sub>도시를 정하면 날짜마다 어느 도시에 있는지 보여 줘요.</Sub>
        )}
        <View style={{ marginTop: 10 }}>
          <Button small title="✈️ 여행 계획하기로 코스 받기" onPress={() => nav.navigate('AutoPlan', { fromTrip: true })} testID="itin-auto" />
        </View>
        <Row style={{ gap: 8, marginTop: 8 }}>
          <View style={{ flex: 1 }}>
            <Button small kind="secondary" title="+ 일정 추가" onPress={() => openAdd(startDay, 'top')} testID="itin-add" />
          </View>
          <View style={{ flex: 1 }}>
            <Button small kind="secondary" title={stops.length ? '도시·경유지 고치기' : '도시 정하기'} onPress={() => nav.navigate('TripSetup', { edit: true })} testID="itin-stops" />
          </View>
        </Row>
        {form?.where === 'top' ? formCard : null}
      </Card>

      <CoachSpot id="days">
      <Card>
        <H>날짜·시간 순 일정</H>
        {l.itinerary.length === 0 && form?.where !== 'top' ? <Empty text="아직 일정이 없어요" /> : null}
        {Array.from({ length: days }, (_, d) => {
          const items = timeline.filter((i) => i.day === d);
          const move = transferOnDay(l.trip, d);
          const city = cityOf(d);
          const dayCost = items.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);
          return (
            <View key={d} style={{ marginTop: 10 }} testID={`itin-dayblock-${d}`}>
              <Row style={{ backgroundColor: d === l.today ? '#e8f0ff' : '#f4f5f7', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 }}>
                <Text style={[s.sub, { fontWeight: '700', color: C.ink, flex: 1 }]}>
                  {d + 1}일차 · {l.dayIso(d).slice(5).replace('-', '/')}
                  {move ? ` · ${move[0].city} → ${move[1].city}` : city ? ` · ${city}` : ''}
                  {d === l.today ? ' · 오늘' : ''}
                </Text>
                {dayCost ? <Sub>예상 {won(dayCost)}</Sub> : null}
              </Row>
              {items.map((i) => (
                <View key={i.id}>
                  <Pressable onPress={() => (form?.editing === i.id ? close() : openEdit(i))} style={{ paddingVertical: 8, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: '#eef1f5' }} testID="itin-item" accessibilityRole="button">
                    <Row>
                      <Text style={[s.body, s.num, { width: 52, color: i.time ? C.ink : C.mute }]}>{i.time ?? '—'}</Text>
                      <Text style={[s.body, { flex: 1, fontWeight: '700' }, i.isPaid && { color: C.mute }]}>
                        {i.title}
                        {i.original ? ' (재설계로 바뀜)' : ''}
                        {i.isUserLocked ? ' 📌' : ''}
                      </Text>
                      <Text style={[s.body, s.num, i.isPaid && { color: C.mute }]}>{i.isPaid ? '낸 돈' : won(i.estimatedCost)}</Text>
                    </Row>
                    <Sub style={{ marginLeft: 52 }}>
                      {itineraryMeta(i)}
                      {i.alternative ? ` · 대체안: ${i.alternative.title} ${won(i.alternative.estimatedCost)}` : ''}
                    </Sub>
                  </Pressable>
                  {form?.where === i.id ? (
                    <View>
                      <Toggle label="꼭 할 일정 📌 (재설계에서 안 바꿈)" value={i.isUserLocked} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isUserLocked: v }))} />
                      <Toggle label="이미 냄" value={i.isPaid} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isPaid: v }))} />
                      {formCard}
                      <Button
                        small
                        kind="ghost"
                        title="이 일정 삭제"
                        onPress={() => {
                          if (run(() => l.removeItineraryItem(i.id))) close();
                        }}
                        testID="itin-delete"
                      />
                    </View>
                  ) : null}
                </View>
              ))}
              {form?.where === d ? (
                formCard
              ) : (
                <Pressable onPress={() => openAdd(d, d)} style={{ paddingVertical: 8, paddingHorizontal: 4 }} accessibilityRole="button" testID={`itin-add-${d}`}>
                  <Text style={[s.sub, { color: C.accent, fontWeight: '700' }]}>+ {d + 1}일차에 추가</Text>
                </Pressable>
              )}
            </View>
          );
        })}
        <Sub style={{ marginTop: 10 }}>일정을 누르면 고치거나, 이미 낸 일정·꼭 할 일정으로 표시할 수 있어요.</Sub>
      </Card>
      </CoachSpot>
    </Screen>
  );
}
