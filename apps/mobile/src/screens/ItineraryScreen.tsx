/** 일정 탭: 도시 경로와 날짜 → 시간 순 일정, 예상 비용 (남은 일정 비용이 예산 계산에 들어간다) */
import { transportKind } from '../tripTransport';
import React, { useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { DEFAULT_CATEGORIES, HOURS_UNKNOWN, clockToMin, diffItinerary, localDayIndex, isClosedAt, isDomesticGround, isLateAt, isNowSlot, offSeasonFor, moveInList, retimeDay, stopForDay, transferOnDay, type ItineraryItem } from '@travel-one/core';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import type { Nav } from '../navigation';
import { won } from '../format';
import { Button, Card, Chip, Empty, Field, H, Row, Screen, Sub, Toggle, s, useScreenScroll } from '../ui/kit';
import { useMemories } from '../memories';
import { TripRouteMap, type StopSel, type TripPlace } from '../ui/TripRouteMap';
import { OffSeasonNote } from '../ui/RegionInfo';
import { C } from '../ui/theme';
import { CoachSpot } from '../ui/Coach';
import { detailTargets } from '../tripStops';
import { LeftoverSuggest } from './LeftoverSuggest';
import { isTransportItem, useBooking } from '../bookingState';
import { TripEditSheet, type EditStep } from '../ui/TripEditSheet';

const num = (v: string) => Number(v.replace(/[^\d]/g, '')) || 0;
const TRANSPORTS = ['도보', '지하철', '버스', '택시', '기차', '항공', '페리', '렌터카'];

const TRANSPORT_ICON: Array<[RegExp, string]> = [
  [/도보|걸어/, '🚶'],
  [/지하철|전철|메트로|유리카모메/, '🚇'],
  [/버스|리무진/, '🚌'],
  [/택시|우버|그랩/, '🚕'],
  [/SRT|KTX/, '🚄'],
  [/기차|열차|신칸센|새마을|ITX|무궁화|철도/, '🚆'],
  [/항공|비행/, '✈️'],
  [/페리|배|보트/, '⛴️'],
  [/자차|렌터카|자동차|운전/, '🚗'],
];

/** 일정 한 줄 설명: 장소 · 이동 수단 · 카테고리. */
export function itineraryMeta(i: ItineraryItem): string {
  const icon = i.transport ? (TRANSPORT_ICON.find(([re]) => re.test(i.transport as string))?.[1] ?? '🧭') : '';
  return [i.place ? `📍 ${i.place}` : '', i.transport ? `${icon} ${i.transport}` : '', i.category].filter(Boolean).join(' · ');
}

function Pick({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: on ? C.btn : C.card, borderWidth: 1.5, borderColor: on ? C.btn : C.line }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && { color: C.onBtn }]}>{label}</Text>
    </Pressable>
  );
}

type FormAt = { day: number; editing: string | null; where: 'top' | number | string };

export function ItineraryScreen() {
  const { ledger: l, refresh, showToast } = useApp();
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
  // 경로 지도: 고른 일정(그날 몇 번째)과 지도에 보이는 날
  const [sel, setSel] = useState<StopSel>(null);
  const [mapDay, setMapDay] = useState(() => Math.min(Math.max(0, l.today), days - 1));
  const { placesOf, savePlaces } = useMemories();
  /** 확정·수정 상태. 확정한 일정은 '일정 수정'을 눌러야 고칠 수 있다 (Son 2026-12-27). */
  const [booking, patchBooking] = useBooking(l.trip.tripId);
  const editing = booking?.edit;
  const locked = !!booking?.confirmedAt && !editing;
  const [sheet, setSheet] = useState<EditStep | null>(null);
  const itemRefs = useRef(new Map<string, View | null>());
  /** 남은 예산 제안 페이지 ('+ 일정 추가'를 누르면 먼저 뜬다). */
  const [suggest, setSuggest] = useState(false);
  /** 스크롤해 내려가면 위에 붙은 요약 카드를 줄인다. */
  const [compact, setCompact] = useState(false);
  /** 지금 시각 (분). 1분마다 다시 본다. */
  const [nowMin, setNowMin] = useState(() => minutesNow());
  React.useEffect(() => {
    const h = setInterval(() => setNowMin(minutesNow()), 60_000);
    return () => clearInterval(h);
  }, []);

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
    const k = l.timeline().filter((x) => x.day === i.day).findIndex((x) => x.id === i.id);
    if (k >= 0) (setSel({ day: i.day, k }), setMapDay(i.day));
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

  /** 수정 시작: 고치기 전 일정을 담아 둔다. */
  const startEdit = () => {
    if (!editing) patchBooking({ edit: { startedAt: new Date().toISOString(), snapshot: l.itinerarySnapshot(), places: placesOf(l.trip.tripId) } });
    setSheet('menu');
  };
  const confirmEdit = () => {
    const ids = new Set(l.itinerary.map((i) => i.id));
    patchBooking({ confirmedAt: new Date().toISOString(), done: (booking?.done ?? []).filter((k) => ids.has(k) || k.startsWith('move-')), edit: undefined });
    setSheet(null);
    close();
    showToast({ text: '바뀐 일정으로 다시 확정했어요' });
  };
  const revertEdit = () => {
    if (!editing) return;
    if (!run(() => l.restoreItinerary(editing.snapshot))) return;
    if (editing.places) savePlaces(l.trip.tripId, editing.places);
    patchBooking({ edit: undefined });
    setSheet(null);
    close();
    setSel(null);
    showToast({ text: '처음 확정한 일정으로 되돌렸어요' });
  };
  const goEdit = (go: () => void) => () => {
    setSheet(null);
    go();
  };
  const bookedItems = l.itinerary.filter((i) => booking?.done.includes(i.id));

  const total = l.itinerary.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);
  const timeline = l.timeline();
  const cityOf = (d: number) => stopForDay(l.trip, d)?.city;
  const stops = l.trip.stops ?? [];
  const startDay = Math.min(Math.max(0, l.today), days - 1);

  const formCard = form ? (
    <View style={{ backgroundColor: C.soft2, borderRadius: 10, padding: 12, marginTop: 8, borderWidth: 1, borderColor: C.line }} testID="itin-form">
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

  // 여행 중일 때만 '지금' 카드를 강조한다 (출발 전·다녀온 뒤에는 오늘이 0일차·마지막 날로 잡힌다)
  const tripDay = l.todayOverride != null ? l.todayOverride : localDayIndex(l.trip, l.now());
  const onTrip = tripDay >= 0 && tripDay < days;
  const where = { country: stops[0]?.country, city: stops[0]?.city, snap: placesOf(l.trip.tripId) };
  // 아무것도 고르지 않은 여행이면 여행 계획하기(추천)로, 일정이 있으면 확정하고 단계별 예약으로
  const planned = l.itinerary.length > 0;
  // 교통편을 이미 골랐으면 그에 맞게: 항공 / 기차·버스·자차 / 필요 없음(숙소부터)
  const tk = transportKind(l.trip, l.itinerary);
  // 국내 여행에서 항공권·교통편 없이 넘어왔고 아직 안 넣었으면 알려 준다
  const needTransport = booking?.transport === 'later' && planned && !l.itinerary.some(isTransportItem);
  const toJeju = !!stops[0] && !isDomesticGround({ country: stops[0].country, city: stops[0].city });
  const addTransport = () => {
    setTitle(`${toJeju ? '항공권' : '교통편'} · ${stops[0]?.city ?? ''} 가는 편`);
    setCat('교통');
    setCost('');
    setTime('');
    setPlace('');
    setTransport(toJeju ? '항공' : 'KTX');
    setAltTitle('');
    setAltCost('');
    setError(null);
    setForm({ day: 0, editing: null, where: 'top' });
  };
  const at = booking?.confirmedAt ? new Date(booking.confirmedAt) : null;
  const changed = editing ? diffItinerary(editing.snapshot, l.itinerarySnapshot()) : null;

  /** 그날 k번째 일정을 위(-1)·아래(+1)로 옮기고 시각·이동을 다시 계산한다. */
  const moveItem = (d: number, id: string, dir: -1 | 1) => {
    const list = timeline.filter((i) => i.day === d);
    const targets = detailTargets(list, d, where);
    const movable = list.map((it, k) => ({ it, t: targets[k] })).filter(({ it }) => canMove(it));
    const at = movable.findIndex((x) => x.it.id === id);
    const next = moveInList(movable, at, dir);
    if (next === movable) return;
    const res = retimeDay(
      next.map(({ it, t }) => ({ id: it.id, time: it.time, minutes: stayOf(t?.stop.start, t?.stop.end, it.category), at: { lat: t.stop.lat, lng: t.stop.lng } })),
      targets[0]?.hotel ?? null,
      targets[0]?.info ?? { transitFare: 2000 },
      Math.max(1, l.trip.members.length),
    );
    if (run(() => res.forEach((r) => l.updateItineraryItem(r.id, { time: r.time, ...(r.transport ? { transport: r.transport } : {}) })))) {
      const k = l.timeline().filter((i) => i.day === d).findIndex((i) => i.id === id);
      if (k >= 0) setSel({ day: d, k });
    }
  };

  return (
    <Screen sticky onScrolled={setCompact}>
      <Card style={{ paddingVertical: compact ? 10 : undefined }} testID="itin-header">
        <Row>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, flexWrap: 'wrap' }}>
            <H>{l.trip.name}</H>
            {locked && at ? <Chip label={`확정됨 ${at.getMonth() + 1}/${at.getDate()}`} tone="ok" /> : editing ? <Chip label="수정 중" tone="review" /> : null}
            {/* 예산이 모자랄 때 대체안으로 다시 짜기 (홈에서 옮김, Son 2026-12-17) */}
            <Pressable onPress={() => nav.navigate('Replan')} accessibilityRole="button" testID="itin-replan" style={({ pressed }) => ({ borderWidth: 1, borderColor: C.accent, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4, opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: C.accent, fontWeight: '800', fontSize: 12 }}>🗺️ 모자라면 재설계</Text>
            </Pressable>
          </View>
        </Row>
        {compact ? null : stops.length ? (
          <Row>
            <Sub style={{ flex: 1 }}>
              {stops.map((x) => `${l.dayIso(x.startDay).slice(5).replace('-', '/')} ${x.city}${x.nights ? ` ${x.nights}박` : ''}`).join(' → ')}
            </Sub>
            <Sub>아직 안 낸 비용 {changed && changed.costBefore !== total ? `${won(changed.costBefore)} → ` : ''}{won(total)}</Sub>
          </Row>
        ) : (
          <Sub>도시를 정하면 날짜마다 어느 도시에 있는지 보여 줘요. · 아직 안 낸 비용 {won(total)}</Sub>
        )}
        <View style={{ marginTop: compact ? 4 : 10 }}>
          {locked ? (
            // 확정한 일정은 큰 버튼 하나로 고친다 (A안, Son 2026-12-27)
            <Button title="✏️ 일정 수정" onPress={() => setSheet('notice')} testID="itin-edit" />
          ) : editing ? (
            <Button title="바뀐 내용 보고 다시 확정하기" onPress={() => setSheet('review')} testID="itin-review" />
          ) : planned ? (
            <Button small title={tk === 'ground' ? '🚄 일정 확정하고 교통편 예약하러 가기' : tk === 'none' ? '🏨 일정 확정하고 숙소 예약하러 가기' : '✈️ 일정 확정하고 항공편 예약하러 가기'} onPress={() => nav.navigate('BookFlow')} testID="itin-auto" />
          ) : (
            <Button small title="✈️ 여행 계획하기로 코스 받기" onPress={() => nav.navigate('AutoPlan', { fromTrip: true })} testID="itin-auto" />
          )}
        </View>
        <Row style={{ gap: 8, marginTop: 8 }}>
          <View style={{ flex: 1 }}>
            {locked ? (
              <Button small kind="secondary" title={bookedItems.length ? '예약 이어서 하기' : '예약하러 가기'} onPress={() => nav.navigate('BookFlow')} testID="itin-book" />
            ) : (
              <Button small kind="secondary" title="+ 일정 추가" onPress={() => setSuggest(true)} testID="itin-add" />
            )}
          </View>
          <View style={{ flex: 1 }}>
            {locked ? (
              <Button small kind="secondary" title="+ 일정 추가" onPress={() => setSuggest(true)} testID="itin-add" />
            ) : editing ? (
              <Button small kind="secondary" title="다른 것도 바꾸기" onPress={() => setSheet('menu')} testID="itin-edit-more" />
            ) : <Button small kind="secondary" title={stops.length ? '도시·경유지 고치기' : '도시 정하기'} onPress={() => nav.navigate('TripSetup', { edit: true })} testID="itin-stops" />}
          </View>
        </Row>
      </Card>
      <LeftoverSuggest open={suggest} onClose={() => setSuggest(false)} onManual={() => (setSuggest(false), openAdd(startDay, 'top'))} />
      <TripEditSheet
        step={sheet}
        booked={bookedItems}
        bookedIds={booking?.done ?? []}
        before={editing?.snapshot}
        after={l.itinerarySnapshot()}
        onClose={() => setSheet(null)}
        onStart={startEdit}
        onRoute={() => setSheet(null)}
        onDates={goEdit(() => nav.navigate('TripSetup', { edit: true }))}
        onReplan={goEdit(() => nav.navigate('AutoPlan', { fromTrip: true }))}
        onConfirm={confirmEdit}
        onRevert={revertEdit}
      />
      {form?.where === 'top' ? <Card>{formCard}</Card> : null}
      {needTransport && form?.where !== 'top' ? (
        <Card testID="itin-no-transport">
          <H>{toJeju ? '항공권이 아직 없어요' : '교통편이 아직 없어요'}</H>
          <Sub>낮 12시쯤 도착해 마지막 날 저녁 6시쯤 돌아오는 걸로 짜 두었어요. 정해지면 넣어 주세요.</Sub>
          <Row style={{ gap: 8, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Button small title={toJeju ? '항공권 넣기' : '교통편 넣기'} onPress={addTransport} testID="itin-transport-add" />
            </View>
            {toJeju ? (
              <View style={{ flex: 1 }}>
                <Button small kind="secondary" title="찾아보기 ↗" onPress={() => Linking.openURL(`https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from GMP to CJU on ${l.dayIso(0)} through ${l.dayIso(days - 1)}`)}&hl=ko&curr=KRW`).catch(() => {})} testID="itin-transport-find" />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Button small kind="ghost" title="필요 없어요" onPress={() => patchBooking({ transport: 'none' })} testID="itin-transport-none" />
            </View>
          </Row>
        </Card>
      ) : null}

      <CoachSpot id="days">
      <Card>
        <H>날짜·시간 순 일정</H>
        {timeline.length ? (
          <View style={{ marginTop: 8 }}>
            <ItinMap
              timeline={timeline}
              days={days}
              place={where}
              day={Math.min(mapDay, days - 1)}
              onDay={(d) => (setMapDay(d), setSel(null))}
              sel={sel}
              onSel={setSel}
              itemRefs={itemRefs.current}
            />
          </View>
        ) : null}
        {l.itinerary.length === 0 && form?.where !== 'top' ? <Empty text="아직 일정이 없어요" /> : null}
        {dayOrder(days, Math.min(mapDay, days - 1)).map((d, order) => {
          const items = timeline.filter((i) => i.day === d);
          const targets = detailTargets(items, d, where);
          const movable = items.filter(canMove);
          const move = transferOnDay(l.trip, d);
          const city = cityOf(d);
          const dayCost = items.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);
          return (
            <View key={d} style={{ marginTop: 10 }} testID={`itin-dayblock-${d}`}>
              {order === 1 ? <Sub style={{ marginBottom: 4 }}>다른 날 일정</Sub> : null}
              <Row style={{ backgroundColor: d === l.today ? C.tint : C.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 }}>
                <Text style={[s.sub, { fontWeight: '700', color: C.ink, flex: 1 }]}>
                  {d + 1}일차 · {l.dayIso(d).slice(5).replace('-', '/')}
                  {move ? ` · ${move[0].city} → ${move[1].city}` : city ? ` · ${city}` : ''}
                  {d === l.today ? ' · 오늘' : ''}
                </Text>
                {dayCost ? <Sub>예상 {won(dayCost)}</Sub> : null}
              </Row>
              {items.map((i, k) => {
                const tg = targets[k];
                const start = clockToMin(i.time);
                const flight = i.transport === '항공';
                const stay = stayOf(tg?.stop.start, tg?.stop.end, i.category);
                const nextStart = clockToMin(items.slice(k + 1).find((x) => clockToMin(x.time) != null)?.time);
                const isNow = onTrip && d === tripDay && start != null && isNowSlot(nowMin, start, nextStart, stay);
                const closed = start != null && !flight && i.category !== '숙박' && isClosedAt(tg?.stop.hours, start, stay);
                const late = start != null && !flight && i.category !== '숙박' && isLateAt(start);
                const st = stopForDay(l.trip, d);
                const off = flight || i.category === '숙박' ? undefined : offSeasonFor(st?.country ?? where.snap?.country ?? '', st?.city ?? where.snap?.city ?? '', i.title, l.dayIso(d), l.itinerary.map((x) => x.title));
                const mi = movable.indexOf(i);
                const picked = sel?.day === d && sel.k === k;
                // 테두리는 내가 고른(누른) 칸에만 (Son 2026-12-17). 이용 불가·밤늦음·지금은 칸 안의 표시로 알려 준다
                const chosen = picked || form?.editing === i.id;
                return (
                <View key={i.id} ref={(r) => void itemRefs.current.set(i.id, r)} collapsable={false}>
                  <View style={{ marginTop: 8, borderRadius: C.radiusSm, borderWidth: chosen ? 2.5 : 1.5, borderColor: chosen ? C.accent : C.line, backgroundColor: chosen ? C.tint : C.card, flexDirection: 'row', overflow: 'hidden' }} testID={chosen ? 'itin-item-chosen' : closed ? 'itin-item-closed' : isNow ? 'itin-item-now' : undefined}>
                  <Pressable onPress={() => (form?.editing === i.id ? close() : (setSel({ day: d, k }), locked ? setForm({ day: i.day, editing: i.id, where: i.id }) : openEdit(i)))} style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 8 }} testID="itin-item" accessibilityRole="button">
                    {isNow ? <Text style={{ color: C.accentInk, fontWeight: '900', fontSize: 12, marginBottom: 2 }}>● 지금</Text> : null}
                    <Row>
                      <Text style={[s.body, s.num, { width: 52, color: i.time ? C.ink : C.mute }]}>{i.time ?? '—'}</Text>
                      <Text style={[s.body, { flex: 1, fontWeight: '700' }, i.isPaid && { color: C.mute }]}>
                        {i.title}
                        {i.original ? ' (재설계로 바뀜)' : ''}
                        {i.isUserLocked ? ' 📌' : ''}
                        {/* 영업시간은 이름 옆에 작게 (Son 2026-12-17) */}
                        {tg?.stop.hours && !flight && i.category !== '숙박' ? <Text testID="itin-hours" style={{ fontSize: Math.round(11 * C.font), fontWeight: '600', color: closed ? C.spent : C.mute }}>{tg.stop.hours === HOURS_UNKNOWN ? `  ${HOURS_UNKNOWN}` : `  영업 ${tg.stop.hours}`}</Text> : null}
                      </Text>
                      <Text style={[s.body, s.num, { marginLeft: 8 }, i.isPaid && { color: C.mute }]}>{i.isPaid ? '낸 돈' : won(i.estimatedCost)}</Text>
                    </Row>
                    {closed ? (
                      <View style={{ alignSelf: 'center', marginVertical: 6, paddingHorizontal: 18, paddingVertical: 5, borderRadius: 999, backgroundColor: '#ef8a8a' }}>
                        <Text style={{ color: '#ffffff', fontWeight: '900' }}>이용 불가{tg?.stop.hours ? ` · 영업 ${tg.stop.hours}` : ''}</Text>
                      </View>
                    ) : null}
                    <Sub style={{ marginLeft: 52 }}>
                      {itineraryMeta(i)}
                      {i.alternative ? ` · 대체안: ${i.alternative.title} ${won(i.alternative.estimatedCost)}` : ''}
                    </Sub>
                    {off ? (
                      <View style={{ marginLeft: 52 }} testID="itin-off-season">
                        <OffSeasonNote text={`${off.text}${off.instead.length ? `. 대신 ${off.instead.join(', ')} 어때요?` : ''}`} />
                      </View>
                    ) : null}
                    {late ? (
                      <View style={{ marginTop: 6, marginLeft: 52, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: C.reviewBg, borderWidth: 1, borderColor: C.scheduled }}>
                        <Text style={[s.sub, { color: C.dark ? '#f3c260' : '#8a4b00', fontWeight: '800' }]}>⚠️ 밤늦은 일정이에요. 안전한 시간대로 일정을 바꿔 주세요</Text>
                      </View>
                    ) : null}
                  </Pressable>
                  {!locked && mi >= 0 && movable.length > 1 ? (
                    <View style={{ justifyContent: 'center', gap: 6, paddingHorizontal: 6, borderLeftWidth: 1, borderLeftColor: C.line }}>
                      <MoveBtn label="▲" disabled={mi === 0} onPress={() => moveItem(d, i.id, -1)} testID={`itin-up-${d}-${k}`} />
                      <MoveBtn label="▼" disabled={mi === movable.length - 1} onPress={() => moveItem(d, i.id, 1)} testID={`itin-down-${d}-${k}`} />
                    </View>
                  ) : null}
                  </View>
                  {form?.where === i.id ? (
                    <View>
                      <Toggle label="꼭 할 일정 📌 (재설계에서 안 바꿈)" value={i.isUserLocked} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isUserLocked: v }))} />
                      <Toggle label="이미 냄" value={i.isPaid} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isPaid: v }))} />
                      {locked ? <Sub style={{ marginTop: 6 }}>확정한 일정이에요. 시각·비용·순서를 고치려면 위의 ‘일정 수정’을 눌러 주세요.</Sub> : formCard}
                      {locked ? null : <Button
                        small
                        kind="ghost"
                        title="이 일정 삭제"
                        onPress={() => {
                          if (run(() => l.removeItineraryItem(i.id))) close();
                        }}
                        testID="itin-delete"
                      />}
                    </View>
                  ) : null}
                </View>
                );
              })}
              {form?.where === d ? (
                formCard
              ) : locked ? null : (
                <Pressable onPress={() => openAdd(d, d)} style={{ paddingVertical: 8, paddingHorizontal: 4 }} accessibilityRole="button" testID={`itin-add-${d}`}>
                  <Text style={[s.sub, { color: C.accent, fontWeight: '700' }]}>+ {d + 1}일차에 추가</Text>
                </Pressable>
              )}
            </View>
          );
        })}
        {locked ? <Sub style={{ marginTop: 10 }}>일정을 누르면 위 지도에 그 장소와 가는 길이 빨갛게 표시돼요. 고치려면 맨 위의 ‘일정 수정’을 눌러 주세요.</Sub> : <Sub style={{ marginTop: 10 }}>일정을 누르면 위 지도에 그 장소와 가는 길이 빨갛게 표시되고, 고치거나 이미 낸 일정·꼭 할 일정으로 표시할 수 있어요. 오른쪽 ▲▼로 순서를 바꾸면 시각과 이동을 다시 계산해요.</Sub>}
      </Card>
      </CoachSpot>
    </Screen>
  );
}

const minutesNow = () => {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
};

/** 순서를 옮길 수 있는 일정: 시각이 있고, 항공·숙박이 아니고, 이미 냈거나 고정한 일정이 아닌 것. */
const canMove = (i: ItineraryItem) => !!i.time && i.transport !== '항공' && i.category !== '숙박' && !i.isPaid && !i.isUserLocked;

/** 머무는 시간 (분): 코스에서 온 일정은 그때의 시작~끝, 아니면 종류별 기본값. */
function stayOf(start: string | undefined, end: string | undefined, category: string): number {
  const a = clockToMin(start);
  const b = clockToMin(end);
  if (a != null && b != null && b > a) return b - a;
  return category === '식비' ? 60 : category === '쇼핑' ? 60 : 90;
}

/** 고른 일차를 맨 위에, 나머지는 원래 순서대로. */
const dayOrder = (days: number, first: number) => [first, ...Array.from({ length: days }, (_, d) => d).filter((d) => d !== first)];

function MoveBtn({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityRole="button" accessibilityLabel={label === '▲' ? '위로 옮기기' : '아래로 옮기기'} testID={testID} style={({ pressed }) => ({ width: 34, height: 30, borderRadius: 8, borderWidth: 1.5, borderColor: C.accent, backgroundColor: pressed ? C.tint : C.card, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 })}>
      <Text style={{ color: C.accentInk, fontWeight: '900', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

/** 일정 탭 경로 지도. 화면 스크롤은 Screen 안쪽에서만 잡히므로 따로 둔다: 번호를 누르면 그 일정으로 내려간다. */
function ItinMap({ timeline, days, place, day, onDay, sel, onSel, itemRefs }: { timeline: ItineraryItem[]; days: number; place: TripPlace; day: number; onDay: (d: number) => void; sel: StopSel; onSel: (v: StopSel) => void; itemRefs: Map<string, View | null> }) {
  const scroller = useScreenScroll();
  const jump = (d: number, k: number) => {
    const it = timeline.filter((x) => x.day === d)[k];
    if (it) setTimeout(() => scroller?.scrollIntoView(itemRefs.get(it.id), 8), 80);
  };
  return (
    <TripRouteMap
      testID="itin-map"
      items={timeline}
      days={days}
      place={place}
      day={day}
      onDay={onDay}
      sel={sel}
      onPin={(d, k) => (onSel({ day: d, k }), jump(d, k))}
      onDetail={() => sel && jump(sel.day, sel.k)}
    />
  );
}
