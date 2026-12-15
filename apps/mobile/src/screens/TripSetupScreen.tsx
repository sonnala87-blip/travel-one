/** 새 여행 만들기 / 여행 정보 고치기 (이름·날짜·동행자) */
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { TripSetupError, buildTrip, findDestination, isIsoDate, personalShare, planStops, tripDayCount } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Button, Card, Field, H, Row, Screen, Segmented, Sub, s } from '../ui/kit';
import { ChoiceChip, StopsEditor, toStopInput, type StopDraft } from '../ui/StopsEditor';
import { C } from '../ui/theme';
import { DateField } from '../ui/DateField';
import type { Nav, RootStack } from '../navigation';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const todayIso = () => new Date().toISOString().slice(0, 10);

/** 새 여행 만들기 */
export function TripSetupScreen() {
  const route = useRoute<RouteProp<RootStack, 'TripSetup'>>();
  if (route.params?.edit) return <TripEdit />;
  return <TripCreate />;
}

function TripCreate() {
  const { createTrip, user, hasTrips } = useApp();
  const nav = useNavigation<Nav>();
  const start0 = addDays(todayIso(), 30);
  const [stops, setStops] = useState<StopDraft[]>([]);
  const [budgetMode, setBudgetMode] = useState<'personal' | 'group'>('personal');
  const [name, setName] = useState('');
  const [start, setStart] = useState(start0);
  const [end, setEnd] = useState(addDays(start0, 3));
  const [myName, setMyName] = useState(user?.name ?? '');
  const [companions, setCompanions] = useState<string[]>([]);
  const [companion, setCompanion] = useState('');
  const [budget, setBudget] = useState('');
  const [error, setError] = useState<string | null>(null);

  const days = isIsoDate(start) && isIsoDate(end) ? tripDayCount(start, end) : 0;
  const allCompanions = companion.trim() && !companions.includes(companion.trim()) ? [...companions, companion.trim()] : companions;
  const input = { stops: toStopInput(stops), startDate: start, endDate: end, totalBudget: num(budget), budgetMode, name, myName, companions: allCompanions };
  const [preview, previewError] = useMemo(() => {
    try {
      return [buildTrip({ ...input, userId: 'me' }), null] as const;
    } catch (e) {
      return [null, stops.length && days >= 1 ? (e as Error).message : null] as const;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(input), days]);
  const people = 1 + allCompanions.length;
  const addCompanion = () => {
    const n = companion.trim();
    if (n && !companions.includes(n)) setCompanions((c) => [...c, n]);
    setCompanion('');
  };

  const save = () => {
    setError(null);
    try {
      createTrip(input);
      // 첫 여행이면 화면 묶음이 바뀌며 홈으로 가고, 이미 여행이 있으면 홈으로 돌아간다
      if (hasTrips) nav.reset({ index: 0, routes: [{ name: 'Tabs' }] });
    } catch (e) {
      setError(e instanceof TripSetupError || e instanceof Error ? e.message : '여행을 만들지 못했어요');
    }
  };

  return (
    <Screen>
      <Card>
        <H>어디로 가요?</H>
        <Sub>나라를 고르고 도시를 골라 주세요. 여러 도시를 돌면 경유지로 추가하고 도시마다 묵을 밤을 정해요.</Sub>
        <View style={{ marginTop: 10 }}>
          <StopsEditor stops={stops} onChange={setStops} totalNights={days >= 1 ? days - 1 : null} />
        </View>
        {preview?.trip.stops?.length ? (
          <Sub style={{ marginTop: 8 }}>
            {preview.trip.stops.map((x) => `${addDays(start, x.startDay).slice(5).replace('-', '/')} ${x.city}${x.nights ? ` ${x.nights}박` : ''}`).join(' → ')} · {[...new Set(preview.trip.stops.map((x) => findDestination(x.country)?.currency))].join('·')}
          </Sub>
        ) : null}
        {previewError ? <Sub style={{ marginTop: 8, color: C.spent }}>{previewError}</Sub> : null}
      </Card>

      <Card>
        <H>언제 가요?</H>
        <Row style={{ gap: 10, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <DateField label="출발일" value={start} onChange={(v) => (setStart(v), setEnd(addDays(v, Math.max(1, days || 4) - 1)))} testID="trip-start" />
          </View>
          <View style={{ flex: 1 }}>
            <DateField label="돌아오는 날" value={end} onChange={setEnd} min={isIsoDate(start) ? start : undefined} testID="trip-end" />
          </View>
        </Row>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {[1, 2, 3, 4, 6].map((n) => (
            <ChoiceChip key={n} label={`${n}박 ${n + 1}일`} on={days === n + 1} onPress={() => isIsoDate(start) && setEnd(addDays(start, n))} />
          ))}
        </View>
        <Sub style={{ marginTop: 8, color: days < 1 && start && end ? C.spent : C.mute }}>{days >= 1 ? `${days - 1 ? `${days - 1}박 ` : ''}${days}일` : '날짜를 골라 주세요'}</Sub>
      </Card>

      <Card>
        <H>누구랑 가요?</H>
        <Field label="내 이름" value={myName} onChangeText={setMyName} placeholder="나" testID="trip-myname" />
        <Row style={{ gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="동행자 이름 (혼자면 비워 두세요)" value={companion} onChangeText={setCompanion} onSubmitEditing={addCompanion} placeholder="예: 민지" testID="trip-companion" />
          </View>
          <View style={{ marginBottom: 12 }}>
            <Button small kind="secondary" title="추가" onPress={addCompanion} disabled={!companion.trim()} testID="trip-companion-add" />
          </View>
        </Row>
        {companions.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {companions.map((c) => (
              <ChoiceChip key={c} label={`${c} ✕`} on={false} onPress={() => setCompanions((l) => l.filter((x) => x !== c))} />
            ))}
          </View>
        ) : null}
        <Sub style={{ marginTop: 6 }}>동행자는 이름만 적어 두고, 나중에 초대 코드로 연결할 수 있어요.</Sub>
      </Card>

      <Card>
        <H>예산</H>
        <Segmented
          options={[
            { value: 'personal', label: '개인 예산 (내 몫)' },
            { value: 'group', label: '전체 예산 (일행 합계)' },
          ]}
          value={budgetMode}
          onChange={setBudgetMode}
        />
        <View style={{ marginTop: 10 }}>
          <Field label={budgetMode === 'group' ? `일행 ${people}명 전체 예산 (원)` : '내 여행 예산 (원)'} value={budget} onChangeText={setBudget} keyboardType="number-pad" placeholder={budgetMode === 'group' ? '4000000' : '1500000'} testID="trip-budget" />
        </View>
        {budgetMode === 'group' && num(budget) > 0 ? (
          <Sub>
            {people}명이 나누면 1인당 {won(personalShare(num(budget), 'group', people))}이에요. 앱의 예산·남은 돈은 내 몫 기준으로 계산해요.
          </Sub>
        ) : null}
        {preview && num(budget) > 0 ? (
          <Sub style={{ marginTop: 4 }}>
            내 몫에서 비상금 {won(preview.budget.reserve)}을 따로 두고, 하루 기본 예산 {won(preview.budget.defaultDaily)}로 시작해요. 카테고리별 예산은 나중에 예산 설정에서 바꿀 수 있어요.
          </Sub>
        ) : null}
        <View style={{ height: 10 }} />
        <Field label="여행 이름 (비우면 자동)" value={name} onChangeText={setName} placeholder={preview?.trip.name ?? '예: 도쿄 3박 4일'} testID="trip-name" />
      </Card>

      {error ? <Sub style={{ color: C.spent, marginBottom: 8 }}>{error}</Sub> : null}
      <Button title={preview ? `${preview.trip.name} 만들기` : '여행 만들기'} onPress={save} disabled={!stops.length || days < 1 || !!previewError} testID="trip-create" />
      <Sub style={{ marginTop: 8 }}>환율은 유럽중앙은행 기준 실시간 환율을 써요 (인터넷이 없거나 목록에 없는 통화는 예시 값). 카드사 확정 금액이 들어오면 그 값으로 바뀌어요.</Sub>
    </Screen>
  );
}

/** 지금 여행의 이름·날짜·동행자 고치기 */
function TripEdit() {
  const { ledger: l, refresh, showToast } = useApp();
  const nav = useNavigation<Nav>();
  const t = l.trip;
  const [name, setName] = useState(t.name);
  const [start, setStart] = useState(t.startDate);
  const [end, setEnd] = useState(addDays(t.startDate, t.days - 1));
  const [newMember, setNewMember] = useState('');
  const [stops, setStops] = useState<StopDraft[]>((t.stops ?? []).map((x) => ({ country: x.country, city: x.city, nights: x.nights })));
  const [error, setError] = useState<string | null>(null);
  const days = isIsoDate(start) && isIsoDate(end) ? tripDayCount(start, end) : 0;
  const outOfRange = l.itinerary.filter((i) => i.day >= days).length;

  const save = () => {
    setError(null);
    if (days < 1 || days > 90) return setError('날짜를 확인해 주세요 (1~90일)');
    let planned;
    try {
      planned = stops.length ? planStops(toStopInput(stops), days) : undefined;
    } catch (e) {
      return setError((e as Error).message);
    }
    const currencies = planned ? [...new Set([...t.localCurrencies, ...planned.map((x) => findDestination(x.country)?.currency).filter((c): c is string => !!c && c !== t.baseCurrency)])] : t.localCurrencies;
    l.updateTrip({ name: name.trim() || t.name, startDate: start, days, ...(planned ? { stops: planned, localCurrencies: currencies } : {}) });
    refresh();
    showToast({ text: '여행 정보를 저장했어요' });
    nav.goBack();
  };

  const run = (fn: () => void) => {
    setError(null);
    try {
      fn();
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen>
      <Card>
        <H>여행 정보</H>
        <Field label="여행 이름" value={name} onChangeText={setName} testID="edit-name" />
        <Row style={{ gap: 10, alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <DateField label="출발일" value={start} onChange={(v) => (setStart(v), setEnd(addDays(v, Math.max(1, days || 1) - 1)))} testID="edit-start" />
          </View>
          <View style={{ flex: 1 }}>
            <DateField label="돌아오는 날" value={end} onChange={setEnd} min={isIsoDate(start) ? start : undefined} testID="edit-end" />
          </View>
        </Row>
        <Sub>{days >= 1 ? `${days}일` : '날짜를 골라 주세요'}</Sub>
        {outOfRange ? <Sub style={{ color: C.scheduled }}>기간 밖이 되는 일정 {outOfRange}개는 마지막 날로 옮겨요.</Sub> : null}
        <Text style={[s.label, { marginTop: 12 }]}>도시·경유지</Text>
        <StopsEditor stops={stops} onChange={setStops} totalNights={days >= 1 ? days - 1 : null} />
        <View style={{ marginTop: 10 }}>
          <Button title="저장" onPress={save} disabled={days < 1} testID="edit-save" />
        </View>
      </Card>

      <Card>
        <H>동행자</H>
        {t.members.map((m) => (
          <Row key={m.id} style={{ paddingVertical: 6 }}>
            <Text style={[s.body, { flex: 1 }]}>
              {m.name}
              {m.id === l.userId ? ' (나)' : ''}
            </Text>
            {m.id !== l.userId ? <Button small kind="ghost" title="빼기" onPress={() => run(() => l.removeMember(m.id))} /> : null}
          </Row>
        ))}
        <Row style={{ gap: 8, alignItems: 'flex-end', marginTop: 6 }}>
          <View style={{ flex: 1 }}>
            <Field label="동행자 추가" value={newMember} onChangeText={setNewMember} placeholder="이름" testID="edit-member" />
          </View>
          <View style={{ marginBottom: 12 }}>
            <Button
              small
              kind="secondary"
              title="추가"
              disabled={!newMember.trim()}
              onPress={() =>
                run(() => {
                  l.addMember(newMember);
                  setNewMember('');
                })
              }
              testID="edit-member-add"
            />
          </View>
        </Row>
        {error ? <Sub style={{ color: C.spent }}>{error}</Sub> : null}
      </Card>
    </Screen>
  );
}
