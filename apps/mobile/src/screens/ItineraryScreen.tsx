/**
 * 일정 탭 (시안 A, Son 2026-12-29): 위에 날짜, 고른 날의 지도와 일정만 보여 준다.
 * 가는 법·비용·대안·고치기·순서는 일정을 눌러 펼치고, 재설계·도시 고치기는 ⋯ 메뉴에 있다.
 * 확정·예약 같은 큰 버튼은 화면 아래에 고정한다.
 */
import { transportKind } from '../tripTransport';
import React, { useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { DEFAULT_CATEGORIES, clockToMin, diffItinerary, estimateTravel, localDayIndex, isClosedAt, isDomesticGround, isLateAt, isNowSlot, offSeasonFor, moveInList, retimeDay, stopForDay, transferOnDay, type ItineraryItem } from '@travel-one/core';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import type { Nav } from '../navigation';
import { won } from '../format';
import { Button, Card, Empty, Field, H, Line, Row, Screen, Sub, Toggle, s, useScreenScroll } from '../ui/kit';
import { useMemories } from '../memories';
import { TripRouteMap, type StopSel, type TripPlace } from '../ui/TripRouteMap';
import { Cut } from '../ui/skin';
import { OffSeasonNote } from '../ui/RegionInfo';
import { C } from '../ui/theme';
import { CoachSpot, useCoach } from '../ui/Coach';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActionMenu, DotsButton, type MenuItem } from '../ui/ActionMenu';
import { MenuButton } from '../ui/MenuButton';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { navTo } from '../navLinks';
import { RouteButton } from '../ui/RouteButton';
import { useTabHeader } from '../ui/TabHeader';
import { useStyle } from '../style/StyleProvider';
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
  if (C.icon !== 'emoji') return [i.place, i.transport, i.category].filter(Boolean).join(', ');
  const icon = i.transport ? (TRANSPORT_ICON.find(([re]) => re.test(i.transport as string))?.[1] ?? '🧭') : '';
  return [i.place ? `📍 ${i.place}` : '', i.transport ? `${icon} ${i.transport}` : '', i.category].filter(Boolean).join(' · ');
}

function Pick({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: on ? C.sel : C.card, borderWidth: 1.5, borderColor: on ? C.sel : C.line }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && { color: C.onSel }]}>{label}</Text>
    </Pressable>
  );
}

type FormAt = { day: number; editing: string | null; where: 'top' | number | string };

/** 다른 여행을 열면 보던 날과 펼친 일정을 처음부터 다시 정한다. */
export function ItineraryScreen() {
  const { ledger } = useApp();
  return <Itinerary key={ledger.trip.tripId} />;
}

function Itinerary() {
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
  const [menu, setMenu] = useState(false);
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const coach = useCoach();
  const { structure } = useStyle();
  /** 지금 시각 (분). 1분마다 다시 본다. */
  const [nowMin, setNowMin] = useState(() => minutesNow());
  React.useEffect(() => {
    const h = setInterval(() => setNowMin(minutesNow()), 60_000);
    return () => clearInterval(h);
  }, []);

  const run = (fn: () => void) => {
    setError(null);
    // 펼친 일정은 순서로 기억하므로, 바뀐 뒤 같은 일정의 새 자리로 옮긴다
    const at = (d: number) => l.timeline().filter((i) => i.day === d);
    const openId = sel ? at(sel.day)[sel.k]?.id : undefined;
    try {
      fn();
      refresh();
      if (sel) {
        const it = l.timeline().find((i) => i.id === openId);
        setSel(it ? { day: it.day, k: at(it.day).findIndex((i) => i.id === it.id) } : null);
      }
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
    if (run(() => (form.editing ? l.updateItineraryItem(form.editing, input) : l.addItineraryItem(input)))) (close(), setMapDay(form.day));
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
  const snap = placesOf(l.trip.tripId);
  // 추천 코스로 만든 여행은 그때 장소를, 아니면 그날 머무는 도시의 장소를 쓴다
  const whereOn = (d: number): TripPlace => {
    const st = stopForDay(l.trip, d) ?? stops[0];
    return { country: st?.country, city: st?.city, snap };
  };
  const where = whereOn(Math.min(mapDay, days - 1));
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
    const targets = detailTargets(list, d, whereOn(d));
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

  const day = Math.min(mapDay, days - 1);
  const items = timeline.filter((i) => i.day === day);
  const targets = detailTargets(items, day, where);
  const movable = items.filter(canMove);
  const move = transferOnDay(l.trip, day);
  const dayCost = items.reduce((a, i) => a + (i.isPaid ? 0 : i.estimatedCost), 0);
  const pickDay = (d: number) => {
    setMapDay(d);
    setSel(null);
    if (form) close();
  };

  useTabHeader({
    title: l.trip.name,
    sub: [stops.map((x) => `${x.city}${x.nights ? ` ${x.nights}박` : ''}`).join(', '), locked && at ? `${at.getMonth() + 1}월 ${at.getDate()}일 확정` : editing ? '수정 중' : ''].filter(Boolean).join(', '),
    right: () => (
      <View style={{ flexDirection: 'row' }}>
        <CoachSpot id="menu-dots">
          <DotsButton onPress={() => setMenu(true)} label="일정 메뉴" testID="itin-menu" />
        </CoachSpot>
        {structure.id === 'classic' ? <MenuButton /> : null}
      </View>
    ),
  });

  const skin = C.skin !== 'plain';
  const cover = C.skin === 'cover';
  const Box = skin ? View : Card;
  const anyOpen = sel?.day === day || !!form;
  const split = cover && !anyOpen && items.length > 0;
  const [listH, setListH] = useState(0);
  const map = (height: number) => (timeline.length ? <ItinMap timeline={timeline} days={days} place={where} day={day} onDay={pickDay} sel={sel} onSel={setSel} itemRefs={itemRefs.current} height={height} /> : null);
  const addButton =
    form?.where === day || form?.where === 'top' ? null : (
    <Pressable onPress={() => setSuggest(true)} accessibilityRole="button" testID="itin-add" style={({ pressed }) => ({ minHeight: 48, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: split ? 'flex-start' : 'center', opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name="add" size={20} color={skin ? C.accentInk : C.ink} />
      <Text style={[s.body, { fontWeight: skin ? '700' : '600' }, skin && { color: C.accentInk }]}>일정 추가</Text>
    </Pressable>
    );
  const pinNo = (k: number) => items.slice(0, k + 1).filter((x) => x.transport !== '항공').length;
  /** 일정 한 줄 (누르면 펼쳐진다). 승차권·첫 장 모양에서는 카드 하나하나가 아니라 이어진 줄이다. */
  const row = (i: ItineraryItem, k: number) => {
    const tg = targets[k];
    const start = clockToMin(i.time);
    const flight = i.transport === '항공';
    const stay = stayOf(tg?.stop.start, tg?.stop.end, i.category);
    const nextStart = clockToMin(items.slice(k + 1).find((x) => clockToMin(x.time) != null)?.time);
    const isNow = onTrip && day === tripDay && start != null && isNowSlot(nowMin, start, nextStart, stay);
    const closed = start != null && !flight && i.category !== '숙박' && isClosedAt(tg?.stop.hours, start, stay);
    const late = start != null && !flight && i.category !== '숙박' && isLateAt(start);
    const st = stopForDay(l.trip, day);
    const off = flight || i.category === '숙박' ? undefined : offSeasonFor(st?.country ?? where.snap?.country ?? '', st?.city ?? where.snap?.city ?? '', i.title, l.dayIso(day), l.itinerary.map((x) => x.title));
    const mi = movable.indexOf(i);
    const open = (sel?.day === day && sel.k === k) || form?.editing === i.id;
    const hours = tg?.stop.hours && !flight && i.category !== '숙박' ? tg.stop.hours : undefined;
    const same = !tg || flight || (tg.from.lat === tg.stop.lat && tg.from.lng === tg.stop.lng);
    const leg = same ? undefined : (tg.stop.travel ?? estimateTravel(tg.from, tg.stop, tg.info ?? { transitFare: 2000 }));
    return (
      <View key={i.id} ref={(r) => void itemRefs.current.set(i.id, r)} collapsable={false}>
        <Box style={skin ? (cover ? { borderBottomWidth: 1, borderBottomColor: C.line } : null) : { padding: 0 }} testID={open ? 'itin-item-chosen' : closed ? 'itin-item-closed' : isNow ? 'itin-item-now' : undefined}>
          <Pressable onPress={() => (open ? (setSel(null), close()) : (setSel({ day, k }), form && close()))} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: split ? 20 : 14, paddingHorizontal: cover ? (split ? 0 : 8) : skin ? 20 : 18, minHeight: skin ? 62 : 68, opacity: pressed ? 0.6 : 1 })} testID="itin-item" accessibilityRole="button" accessibilityState={{ expanded: open }}>
            {skin && !cover ? (
              // 지도 핀과 같은 번호 (항공편은 지도에 없어서 비행기)
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: open ? C.accent : C.bg, alignItems: 'center', justifyContent: 'center' }}>
                {flight ? <Ionicons name="airplane-outline" size={15} color={open ? C.onAccent : C.ink} /> : <Text style={{ fontSize: Math.round(14 * C.font), fontWeight: '700', color: open ? C.onAccent : C.ink }}>{pinNo(k)}</Text>}
              </View>
            ) : null}
            {cover && split ? null : <Text style={[s.body, s.num, { width: Math.round(48 * C.font), color: i.time && !i.isPaid ? (skin ? C.accentInk : C.ink) : C.mute }]}>{i.time ?? '–'}</Text>}
            <View style={{ flex: 1 }}>
              {split ? <Text style={{ fontSize: Math.round(28 * C.font), lineHeight: Math.round(38 * C.font), fontWeight: '800', letterSpacing: -0.5, color: i.isPaid ? C.mute : C.accentInk }}>{i.time ?? '–'}</Text> : null}
              <Text style={[s.body, { fontWeight: skin ? '700' : '600' }, skin && { fontSize: Math.round(17 * C.font), lineHeight: Math.round(25 * C.font) }]}>{i.title}</Text>
              {i.place && i.place !== i.title ? (
                <Sub>{i.place}</Sub>
              ) : null}
              {isNow ? <Text style={[s.sub, { color: C.accentInk, fontWeight: '700' }]}>지금</Text> : null}
              {closed ? <Text style={[s.sub, { color: C.spent, fontWeight: '700' }]}>이 시간에는 문을 닫아요</Text> : null}
              {late ? <Text style={[s.sub, { color: C.spent, fontWeight: '700' }]}>밤늦은 일정이에요. 안전한 시간으로 바꿔 주세요</Text> : null}
              {off ? <Text style={[s.sub, { color: C.accentInk, fontWeight: '700' }]}>철이 안 맞는 곳이에요</Text> : null}
            </View>
            {split ? null : <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.mute} />}
          </Pressable>
          {open ? (
            <View style={{ paddingHorizontal: cover ? 8 : skin ? 20 : 18, paddingBottom: 16 }} testID="itin-item-open">
              <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
                {leg && tg ? <Line label="가는 법" value={`${tg.from.name}에서 ${i.transport && i.transport !== '도보' && leg.mode !== '도보' ? i.transport : leg.mode} 약 ${leg.minutes}분, ${leg.km}km`} /> : i.transport ? <Line label="가는 법" value={i.transport} /> : null}
                <Line label="비용" value={i.isPaid ? '이미 냈어요' : i.estimatedCost ? won(i.estimatedCost) : '없음'} />
                {hours ? <Line label="영업시간" value={hours} warn={closed} /> : null}
                {i.alternative ? <Line label="아낄 때 대안" value={`${i.alternative.title} ${won(i.alternative.estimatedCost)}`} /> : null}
                {i.original ? <Sub style={{ marginTop: 4 }}>재설계로 바뀐 일정이에요.</Sub> : null}
                {off ? (
                  <View testID="itin-off-season">
                    <OffSeasonNote text={`${off.text}${off.instead.length ? `. 대신 ${off.instead.join(', ')} 어때요?` : ''}`} />
                  </View>
                ) : null}
              </View>
              {form?.where !== i.id ? (
                <>
                  {tg && !flight ? (
                    <Row style={{ gap: 8, marginTop: 12 }}>
                      {leg || tg.guess ? (
                        <View style={{ flex: 1 }}>
                          <RouteButton small from={tg.from} to={navTo(tg)} mode={leg?.mode} testID="itin-route" />
                        </View>
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <Button small kind="secondary" title="장소 정보" onPress={() => setDetail(tg)} testID="itin-place-info" />
                      </View>
                    </Row>
                  ) : null}
                  {!locked ? (
                    <Row style={{ gap: 8, marginTop: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Button small kind="secondary" title="고치기" onPress={() => openEdit(i)} testID="itin-item-edit" />
                      </View>
                      {mi >= 0 && movable.length > 1 ? (
                        <>
                          <MoveBtn up disabled={mi === 0} onPress={() => moveItem(day, i.id, -1)} testID={`itin-up-${day}-${k}`} />
                          <MoveBtn disabled={mi === movable.length - 1} onPress={() => moveItem(day, i.id, 1)} testID={`itin-down-${day}-${k}`} />
                        </>
                      ) : null}
                    </Row>
                  ) : (
                    <Sub style={{ marginTop: 10 }}>시각, 비용, 순서를 고치려면 아래 ‘일정 수정’을 눌러 주세요.</Sub>
                  )}
                </>
              ) : null}
              {form?.where === i.id || locked ? (
                <View style={{ marginTop: 6 }}>
                  <Toggle label="꼭 할 일정" hint="재설계할 때 바꾸지 않아요" value={i.isUserLocked} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isUserLocked: v }))} />
                  <Toggle label="이미 냈어요" value={i.isPaid} onChange={(v) => run(() => l.updateItineraryItem(i.id, { isPaid: v }))} />
                </View>
              ) : null}
              {form?.where === i.id && !locked ? (
                <View>
                  {formCard}
                  <Button
                    small
                    kind="ghost"
                    title="이 일정 삭제"
                    onPress={() => {
                      if (run(() => l.removeItineraryItem(i.id))) (close(), setSel(null));
                    }}
                    testID="itin-delete"
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </Box>
      </View>
    );
  };

  const menuItems: MenuItem[] = [
    { icon: 'swap-horizontal-outline', title: '일정 재설계', text: '예산이 모자라면 더 싼 일정으로 바꿔요', testID: 'itin-replan', onPress: () => nav.navigate('Replan') },
    ...(locked ? [] : [{ icon: 'location-outline', title: stops.length ? '도시·경유지 고치기' : '도시 정하기', testID: 'itin-stops', onPress: () => nav.navigate('TripSetup', { edit: true }) }]),
    ...(editing ? [{ icon: 'create-outline', title: '다른 것도 바꾸기', text: '날짜, 도시, 코스 다시 짜기, 되돌리기', testID: 'itin-edit-more', onPress: () => setTimeout(() => setSheet('menu'), 350) }] : []),
    { icon: 'help-circle-outline', title: '사용법 보기', testID: 'itin-help', onPress: () => setTimeout(() => coach?.start(), 350) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ActionMenu open={menu} title="일정 메뉴" items={menuItems} onClose={() => setMenu(false)} />
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
      <LeftoverSuggest open={suggest} onClose={() => setSuggest(false)} onManual={() => (setSuggest(false), openAdd(day, day))} />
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
      <Screen sticky resetKey={mapDay} stickyBg={C.hero}>
        <CoachSpot id="days">
          <DayTabs days={days} day={day} today={onTrip ? tripDay : -1} label={(d) => l.dayIso(d).slice(5).replace('-', '/').replace(/^0/, '')} onDay={pickDay} />
        </CoachSpot>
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
                  <Button small kind="secondary" title="찾아보기" onPress={() => Linking.openURL(`https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from GMP to CJU on ${l.dayIso(0)} through ${l.dayIso(days - 1)}`)}&hl=ko&curr=KRW`).catch(() => {})} testID="itin-transport-find" />
                </View>
              ) : null}
              <View style={{ flex: 1 }}>
                <Button small kind="ghost" title="필요 없어요" onPress={() => patchBooking({ transport: 'none' })} testID="itin-transport-none" />
              </View>
            </Row>
          </Card>
        ) : null}
        {skin ? null : map(210)}
        {move ? (
          <Text style={[s.body, { fontWeight: '600' }]}>
            {move[0].city}에서 {move[1].city}(으)로 옮기는 날
          </Text>
        ) : null}
        {!items.length && form?.where !== day && form?.where !== 'top' ? <Empty text={planned ? '이날은 일정이 없어요' : '아직 일정이 없어요'} /> : null}
        {skin ? (
          // 2안: 지도를 왼쪽에 길게, 일정은 오른쪽에. 일정을 펼치면 지도가 위로 올라가고 일정이 넓어진다
          <View style={{ flexDirection: split ? 'row' : 'column', alignItems: split ? 'flex-start' : 'stretch', gap: split ? 18 : C.gap - 10 }}>
            <View style={split ? { width: 142 } : null}>{map(split ? Math.min(720, Math.max(300, listH)) : 210)}</View>
            {items.length || !form ? (
              <View style={split ? { flex: 1 } : null} onLayout={(e) => split && setListH(Math.round(e.nativeEvent.layout.height))}>
                {cover ? (
                  <>
                    {items.map(row)}
                    {addButton}
                  </>
                ) : (
                  <Card style={{ paddingHorizontal: 0, paddingTop: 6, paddingBottom: addButton ? 6 : 12 }}>
                    {items.map(row)}
                    {addButton ? <Cut pad={0} gap={4} /> : null}
                    {addButton}
                  </Card>
                )}
              </View>
            ) : null}
          </View>
        ) : (
          items.map(row)
        )}
        {form?.where === day ? <Card>{formCard}</Card> : null}
        {skin ? null : addButton}
        {total ? (
          <Sub style={{ textAlign: 'center' }}>
            {dayCost ? `이날 예상 ${won(dayCost)}, ` : ''}여행 전체에서 아직 안 낸 돈 {changed && changed.costBefore !== total ? `${won(changed.costBefore)}에서 ` : ''}
            {won(total)}
          </Sub>
        ) : null}
      </Screen>
      {/* 큰 버튼은 늘 아래에. 확정한 일정은 '일정 수정' 하나로 고친다 (A안, Son 2026-12-27) */}
      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, backgroundColor: C.bg, flexDirection: 'row', gap: 8 }} testID="itin-actions">
        {locked ? (
          <>
            <View style={{ flex: 1 }}>
              <Button title="일정 수정" onPress={() => setSheet('notice')} testID="itin-edit" />
            </View>
            <View style={{ flex: 1 }}>
              <Button kind="secondary" title={bookedItems.length ? '예약 이어서 하기' : '예약하러 가기'} onPress={() => nav.navigate('BookFlow')} testID="itin-book" />
            </View>
          </>
        ) : (
          <View style={{ flex: 1 }}>
            {editing ? (
              <Button title="바뀐 내용 보고 다시 확정하기" onPress={() => setSheet('review')} icon="arrow-forward" testID="itin-review" />
            ) : planned ? (
              <Button title={tk === 'ground' ? '일정 확정하고 교통편 예약하기' : tk === 'none' ? '일정 확정하고 숙소 예약하기' : '일정 확정하고 예약하기'} onPress={() => nav.navigate('BookFlow')} icon="arrow-forward" testID="itin-auto" />
            ) : (
              <Button title="여행 계획하기로 코스 받기" onPress={() => nav.navigate('AutoPlan', { fromTrip: true })} icon="arrow-forward" testID="itin-auto" />
            )}
          </View>
        )}
      </View>
    </View>
  );
}

/** 날짜 고르기: 5일까지는 한 줄에 꽉 채우고, 더 길면 옆으로 민다. */
function DayTabs({ days, day, today, label, onDay }: { days: number; day: number; today: number; label: (d: number) => string; onDay: (d: number) => void }) {
  const ref = useRef<ScrollView>(null);
  const wide = days > 5;
  React.useEffect(() => {
    if (wide) ref.current?.scrollTo({ x: Math.max(0, (day - 1) * 72), animated: false });
  }, [day, wide]);
  const tabs = Array.from({ length: days }, (_, d) => {
    const on = d === day;
    // 1안은 고른 날만 강조색으로 채우고, 2안은 먹색 머리에 종이색 칸을 붙인다
    const bg = C.skin === 'cover' ? (on ? C.bg : 'transparent') : C.skin === 'ticket' ? (on ? C.accent : 'transparent') : on ? C.sel : C.card;
    const ink = C.skin === 'cover' ? (on ? C.ink : C.onHero) : C.skin === 'ticket' ? (on ? C.onAccent : C.ink) : on ? C.onSel : C.ink;
    const sub = C.skin === 'plain' && !on ? C.mute : C.skin === 'ticket' && !on ? C.mute : ink;
    return (
      <Pressable key={d} onPress={() => onDay(d)} accessibilityRole="tab" accessibilityState={{ selected: on }} testID={`itin-map-day-${d}`} style={{ ...(wide ? { width: 66 } : { flex: 1 }), minHeight: C.skin === 'plain' ? 56 : 66, borderRadius: C.skin === 'cover' ? 0 : C.radiusSm, alignItems: 'center', justifyContent: 'center', backgroundColor: bg }}>
        <Text style={{ fontSize: Math.round(15 * C.font), fontWeight: '700', color: ink }}>{d === today ? '오늘' : `${d + 1}일차`}</Text>
        <Text style={{ fontSize: Math.round(13 * C.font), color: sub }}>{label(d)}</Text>
      </Pressable>
    );
  });
  if (!wide) return <View style={{ flexDirection: 'row', gap: 6 }}>{tabs}</View>;
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {tabs}
    </ScrollView>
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

function MoveBtn({ up, onPress, disabled, testID }: { up?: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={up ? '순서 위로' : '순서 아래로'} testID={testID} style={({ pressed }) => ({ width: 48, height: 42, borderRadius: C.radiusSm, borderWidth: 1.5, borderColor: C.line, backgroundColor: pressed ? C.soft : C.card, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 })}>
      <Ionicons name={up ? 'arrow-up' : 'arrow-down'} size={20} color={C.ink} />
    </Pressable>
  );
}

/** 일정 탭 경로 지도. 화면 스크롤은 Screen 안쪽에서만 잡히므로 따로 둔다: 번호를 누르면 그 일정으로 내려간다. */
function ItinMap({ timeline, days, place, day, onDay, sel, onSel, itemRefs, height }: { height: number; timeline: ItineraryItem[]; days: number; place: TripPlace; day: number; onDay: (d: number) => void; sel: StopSel; onSel: (v: StopSel) => void; itemRefs: Map<string, View | null> }) {
  const scroller = useScreenScroll();
  const jump = (d: number, k: number) => {
    const it = timeline.filter((x) => x.day === d)[k];
    if (it) setTimeout(() => scroller?.scrollIntoView(itemRefs.get(it.id), C.hero ? 320 : 8), C.hero ? 250 : 80);
  };
  // 2안은 일정을 펼치면 지도가 위로 올라가 자리가 바뀌므로, 누른 일정으로 따라간다
  const opened = sel ? `${sel.day}-${sel.k}` : '';
  React.useEffect(() => {
    if (C.skin === 'cover' && sel) jump(sel.day, sel.k);
  }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <TripRouteMap
      testID="itin-map"
      mapOnly
      height={height}
      items={timeline}
      days={days}
      place={place}
      day={day}
      onDay={onDay}
      sel={sel}
      onPin={(d, k) => (onSel({ day: d, k }), C.skin !== 'cover' && jump(d, k))}
    />
  );
}
