/**
 * 지금 여행: 고른 스타일(프리셋)대로 위쪽(제목·여행지 사진·오늘 동선 지도)과 카드를 그린다.
 * 카드는 프리셋의 widgets 순서대로. 바둑판(벤토) 배치면 반칸 카드(다음 일정·날씨·오늘 쓴 돈·정산)를 2열로.
 * 화면을 길게 누르면 편집 모드: 카드 켜고 끄기, 순서 바꾸기.
 */
import { merchantLabel } from '@travel-one/core';
import React, { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { cityInfoFor, forecastReaches, recommend, stopForDay, tripForecast, tripPhase, weatherLabel, type Recommendation } from '@travel-one/core';
import { useLiveWeather } from '../weather';
import { useApp } from '../store';
import { useMemories } from '../memories';
import { useStyle } from '../style/StyleProvider';
import { WIDGETS, type WidgetId } from '../style/presets';
import { money, won } from '../format';
import { Bar, Button, Card, H, Ico, Row, Screen, Sub, s } from '../ui/kit';
import { C, mix } from '../ui/theme';
import { RouteMap, Donut } from '../ui/RouteMap';
import { usePhoto } from '../ui/RefPhoto';
import { detailTargets } from '../tripStops';
import { itineraryMeta } from './ItineraryScreen';
import { WidgetEditor } from './StyleScreen';
import { RecapPrompt } from './RecapScreen';

type Go = (name: string, params?: object) => void;
const POSTER = require('../../assets/media/sapporo-poster.jpg');

// 카드 알림·메일 연동 카드는 뺐다: 출시 전엔 영수증 사진 하나로 (Son 2026-12-17)
const TIPS: Array<{ emoji: string; title: string; text: string; to: string; params?: object }> = [
  { emoji: '🗺️', title: '모자라면 재설계', text: '예산이 넘칠 것 같으면 대체안으로 일정을 다시 짜 줘요.', to: 'Replan' },
  { emoji: '👥', title: '같이 쓰고 나누기', text: '동행자를 초대하면 누가 얼마 보낼지 바로 계산돼요.', to: 'Settlement' },
  { emoji: '🧾', title: '영수증', text: '찍거나 고르면 상호·메뉴·금액을 읽고 총금액을 지출로 넣어요.', to: 'Add', params: { receipt: true } },
];

/** 지금 여행 화면들(오늘·지도·AI 동행)이 같이 쓰는 문맥: 탭 이동, 오늘이 며칠째인지, 기억해 둔 장소. */
export function useHomeCtx(): Ctx {
  const { ledger: l } = useApp();
  const { placesOf } = useMemories();
  const nav = useNavigation();
  // 이 화면이 탭 밖(스택)에 있어도 탭 화면은 'Tabs' 안으로 간다
  const TABS = ['Start', 'Home', 'Plan', 'Money', 'Transactions', 'Settlement', 'Me'];
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(...((TABS.includes(name) ? ['Tabs', { screen: name, params }] : [name, params]) as [string, object?]));
  const ph = tripPhase(l.trip, l.now());
  const fromDay = ph.phase === 'during' ? l.today : 0;
  return { go, fromDay, ph, places: placesOf(l.trip.tripId) };
}

export function HomeScreen() {
  const { preset, update, structure } = useStyle();
  const ctx = useHomeCtx();
  const [editing, setEditing] = useState(false);

  // '홈' 탭이 있는 구조에서는 사용법·기능 소개·추천 칸이 홈으로 옮겨 갔다 (Son 2026-12-17)
  const onStart = structure.tabs.some((t) => t.route === 'Start');
  const MOVED: WidgetId[] = ['guide', 'recs'];
  const all = preset.widgets;
  const widgets = onStart ? all.filter((w) => !MOVED.includes(w)) : all;
  const keep = onStart ? all.filter((w) => MOVED.includes(w)) : [];
  const toggle = (w: WidgetId) => update({ widgets: [...(widgets.includes(w) ? widgets.filter((x) => x !== w) : [...widgets, w]), ...keep] });
  const move = (w: WidgetId, d: -1 | 1) => {
    const i = widgets.indexOf(w);
    const j = i + d;
    if (i < 0 || j < 0 || j >= widgets.length) return;
    const n = [...widgets, ...keep];
    [n[i], n[j]] = [n[j], n[i]];
    update({ widgets: n });
  };

  // 벤토: 반칸 카드 둘이 이어지면 한 줄에
  const rows: WidgetId[][] = [];
  for (const w of widgets) {
    const last = rows[rows.length - 1];
    if (preset.layout === 'bento' && WIDGETS[w].half && last?.length === 1 && WIDGETS[last[0]].half) last.push(w);
    else rows.push([w]);
  }

  return (
    <Screen>
      <Pressable onLongPress={() => setEditing(true)} delayLongPress={450} accessibilityHint="길게 누르면 카드 편집" testID="home-top">
        <Top ctx={ctx} />
      </Pressable>
      <RecapPrompt />
      {editing ? (
        <Card testID="home-edit">
          <Row>
            <H>카드 편집</H>
            <Button small title="완료" onPress={() => setEditing(false)} testID="home-edit-done" />
          </Row>
          <Sub>켜고 끄거나, ≡를 끌거나 ▲▼로 순서를 바꿔요. 기본 스타일을 고치면 나만의 프리셋으로 저장돼요.</Sub>
          <WidgetEditor widgets={widgets} onToggle={toggle} onMove={move} onReorder={(next) => update({ widgets: [...next, ...keep] })} hide={onStart ? MOVED : undefined} />
        </Card>
      ) : null}
      {rows.map((r) => (
        <Pressable key={r.join('+')} onLongPress={() => setEditing(true)} delayLongPress={450} style={{ flexDirection: 'row', gap: 12 }}>
          {r.map((w) => (
            <View key={w} style={{ flex: 1 }}>
              <Widget id={w} ctx={ctx} half={r.length > 1 || (preset.layout === 'bento' && !!WIDGETS[w].half)} />
            </View>
          ))}
        </Pressable>
      ))}
      {!widgets.length ? (
        <Card>
          <Sub>보이는 카드가 없어요. 화면을 길게 눌러 카드를 켜 주세요.</Sub>
        </Card>
      ) : null}
      {!editing ? <Sub style={{ textAlign: 'center' }}>화면을 길게 누르면 카드를 켜고 끄거나 순서를 바꿀 수 있어요.</Sub> : null}
    </Screen>
  );
}

export interface Ctx {
  go: Go;
  fromDay: number;
  ph: ReturnType<typeof tripPhase>;
  places: ReturnType<ReturnType<typeof useMemories>['placesOf']>;
}

function useWhen(ctx: Ctx) {
  const { ledger: l } = useApp();
  const ph = ctx.ph;
  const when = ph.phase === 'before' ? `출발 D-${ph.daysUntil}` : ph.phase === 'after' ? '여행 끝' : `${l.today + 1}일차`;
  const city = stopForDay(l.trip, ctx.fromDay)?.city;
  return { when, city };
}

/** 오늘(여행 전이면 첫날) 동선. */
export function useDayRoute(ctx: Ctx) {
  const { ledger: l } = useApp();
  const items = l.timeline();
  const day = ctx.fromDay;
  const st = stopForDay(l.trip, day);
  const targets = detailTargets(items, day, { country: st?.country, city: st?.city, snap: ctx.places });
  const list = items.filter((i) => i.day === day);
  return { list, targets, day };
}

function Top({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const { preset } = useStyle();
  const { when, city } = useWhen(ctx);
  const route = useDayRoute(ctx);
  const photo = usePhoto(preset.top === 'photo' ? city : undefined);
  const date = new Date(Date.parse(`${l.dayIso(ctx.fromDay)}T00:00:00Z`));
  const dateLabel = `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일 ${'일월화수목금토'[date.getUTCDay()]}요일`;

  if (preset.top === 'photo')
    return (
      <View style={{ height: 190, borderRadius: C.radius, overflow: 'hidden', backgroundColor: C.accent }} testID="home-top-photo">
        <Image source={photo?.url ? { uri: photo.url } : POSTER} style={{ position: 'absolute', width: '100%', height: '100%' }} resizeMode="cover" />
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: C.dark ? 'rgba(5,8,14,0.55)' : 'rgba(15,22,34,0.28)' }} />
        <View style={{ flex: 1, justifyContent: 'flex-end', padding: 16 }}>
          <Text style={{ color: 'rgba(255,255,255,0.92)', fontWeight: '700' }}>{dateLabel}</Text>
          <Text style={{ color: '#fff', fontWeight: '900', fontSize: Math.round(28 * C.font), textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 8 }}>
            {city ?? l.trip.name} {when}
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.9)', marginTop: 2 }}>{l.trip.name}</Text>
        </View>
      </View>
    );

  if (preset.top === 'map') {
    const pts = route.targets.filter((t) => !t.flight).map((t) => ({ lat: t.stop.lat, lng: t.stop.lng }));
    const minutes = route.targets.reduce((a, t) => a + (t.stop.travel?.minutes ?? 0), 0);
    return (
      <View testID="home-top-map">
        {pts.length ? <RouteMap points={pts} height={190} current={0} /> : null}
        <Card style={{ marginTop: pts.length ? -28 : 0, marginHorizontal: pts.length ? 10 : 0 }}>
          <Sub>
            {l.trip.name} · {when}
          </Sub>
          <Text style={[s.body, { fontWeight: '800', fontSize: Math.round(18 * C.font) }]}>
            {ctx.ph.phase === 'during' ? '오늘' : `${route.day + 1}일차`} {route.list.length}곳{minutes ? ` · 이동 ${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)}시간 ` : ''}${minutes % 60}분` : ''}
          </Text>
        </Card>
      </View>
    );
  }

  const first = route.list.find((i) => !i.isPaid) ?? route.list[0];
  const firstPlace = first ? (first.place ?? first.title).replace(/^(점심|저녁|간식)\s*·\s*/, '') : undefined;

  if (preset.top === 'greet') {
    const h = new Date().getHours();
    const hello = h < 5 ? '늦은 밤이에요' : h < 11 ? '좋은 아침이에요' : h < 17 ? '좋은 오후예요' : '좋은 저녁이에요';
    const line2 = ctx.ph.phase === 'before' ? `떠나기 ${ctx.ph.daysUntil}일 전이에요` : ctx.ph.phase === 'after' ? '여행은 어떠셨어요?' : firstPlace ? `오늘은 ${firstPlace}부터` : '오늘도 즐거운 여행 되세요';
    return (
      <View style={{ paddingTop: 2, paddingBottom: 4 }} testID="home-top-greet">
        <Sub>
          {l.trip.name} · {when}
          {city ? ` · ${city}` : ''}
        </Sub>
        <Text style={[s.big, { fontSize: Math.round(27 * C.font), lineHeight: Math.round(34 * C.font), marginTop: 4, letterSpacing: 0 }]}>
          {hello},{'\n'}
          {line2}
        </Text>
      </View>
    );
  }

  if (preset.top === 'band')
    return (
      <View style={{ marginHorizontal: -16, marginTop: -16, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 22, backgroundColor: C.accent, borderBottomLeftRadius: C.radius, borderBottomRightRadius: C.radius }} testID="home-top-band">
        <Text style={{ color: C.onAccent, opacity: 0.85, fontWeight: '600', fontSize: Math.round(13 * C.font) }}>
          {when} · {dateLabel}
        </Text>
        <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: Math.round(24 * C.font), marginTop: 2 }}>{l.trip.name}</Text>
        {city ? <Text style={{ color: C.onAccent, opacity: 0.85, marginTop: 2, fontSize: Math.round(13 * C.font) }}>{city}</Text> : null}
      </View>
    );

  if (preset.top === 'center') {
    const chips = [when, dateLabel.replace(/요일$/, ''), city].filter(Boolean) as string[];
    return (
      <View style={{ alignItems: 'center', paddingTop: 4, paddingBottom: 2 }} testID="home-top-center">
        <Text style={[s.big, { fontSize: Math.round(24 * C.font), textAlign: 'center' }]}>{l.trip.name}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 8 }}>
          {chips.map((c) => (
            <View key={c} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: C.soft }}>
              <Text style={{ fontSize: Math.round(12 * C.font), color: C.mute, fontWeight: '600' }}>{c}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={{ paddingTop: 4 }} testID="home-top-title">
      <Sub>
        {when}
        {city ? ` · ${city}` : ''}
      </Sub>
      <Text style={[s.big, { fontSize: Math.round(26 * C.font) }]}>{l.trip.name}</Text>
    </View>
  );
}

export function Widget({ id, ctx, half }: { id: WidgetId; ctx: Ctx; half: boolean }) {
  switch (id) {
    case 'budget':
      return <BudgetWidget ctx={ctx} />;
    case 'next':
      return <NextWidget ctx={ctx} half={half} />;
    case 'timeline':
      return <TimelineWidget ctx={ctx} />;
    case 'photos':
      return <PhotosWidget ctx={ctx} />;
    case 'todaySpent':
      return <TodayWidget ctx={ctx} />;
    case 'quick':
      return <QuickWidget ctx={ctx} />;
    case 'weather':
      return <WeatherWidget ctx={ctx} half={half} />;
    case 'recent':
      return <RecentWidget ctx={ctx} />;
    case 'settle':
      return <SettleWidget ctx={ctx} />;
    case 'review':
      return <ReviewWidget ctx={ctx} />;
    case 'guide':
      return <GuideWidget ctx={ctx} />;
    case 'recs':
      return <RecsWidget ctx={ctx} />;
  }
}

function BudgetWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l, forecast: f } = useApp();
  const { preset } = useStyle();
  const sm = f.summary;
  const free = sm.freeToSpend;
  const daysLeft = Math.max(1, l.trip.days - ctx.fromDay);
  const parts = [
    { label: '쓴 돈', value: sm.actualSpent, color: C.spent },
    { label: '결제 예정', value: sm.scheduled, color: C.scheduled },
    { label: '남은 일정', value: sm.essentialUpcoming, color: C.essential },
    { label: '비상금', value: sm.reserve, color: C.reserve },
  ];
  const { when } = useWhen(ctx);
  const freeText = <Text style={[s.big, free < 0 && { color: C.spent }]}>{won(free)}</Text>;
  const legend = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
      {parts.map((p) => (
        <Row key={p.label} style={{ gap: 5, justifyContent: 'flex-start' }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.color }} />
          <Sub>{p.label}</Sub>
        </Row>
      ))}
    </View>
  );

  if (preset.budget === 'solid' || preset.budget === 'gradient') {
    const on = C.onAccent;
    const fill = preset.budget === 'gradient' ? { backgroundColor: C.accent, experimental_backgroundImage: `linear-gradient(135deg, ${C.accent}, ${C.accent2})` } : { backgroundColor: C.accent };
    const onParts = [
      { value: sm.actualSpent, color: on },
      { value: sm.scheduled, color: mix(C.accent, on, 0.7) },
      { value: sm.essentialUpcoming, color: mix(C.accent, on, 0.42) },
      { value: sm.reserve, color: mix(C.accent, on, 0.22) },
    ];
    return (
      <Card onPress={() => ctx.go('Money')} testID="w-budget" style={[fill as object, { borderColor: 'transparent' }]}>
        <Text style={{ color: on, opacity: 0.85, fontSize: Math.round(13 * C.font) }}>{when} · 자유롭게 쓸 수 있는 돈</Text>
        <Text style={[s.big, { color: free < 0 ? '#ffd3d0' : on }]}>{won(free)}</Text>
        <Text style={{ color: on, opacity: 0.85, fontSize: Math.round(13 * C.font) }}>
          남은 {daysLeft}일 동안 하루 {won(Math.max(0, Math.floor(free / daysLeft)))}씩 쓸 수 있어요
        </Text>
        <View style={{ marginTop: 10, height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row', gap: 2, backgroundColor: mix(C.accent, on, 0.12) }}>
          {onParts.map((p, i) => (
            <View key={i} style={{ flex: Math.max(0, p.value), backgroundColor: p.color }} />
          ))}
          <View style={{ flex: Math.max(0, free) }} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
          {parts.map((p, i) => (
            <Row key={p.label} style={{ gap: 5, justifyContent: 'flex-start' }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: onParts[i].color }} />
              <Text style={{ color: on, opacity: 0.85, fontSize: Math.round(12 * C.font) }}>{p.label}</Text>
            </Row>
          ))}
        </View>
      </Card>
    );
  }

  if (preset.budget === 'strip')
    return (
      <Card onPress={() => ctx.go('Money')} testID="w-budget" tone={0}>
        <Row>
          <Sub>자유롭게 쓸 수 있는 돈</Sub>
          <Text style={[s.body, s.num, { fontSize: Math.round(18 * C.font) }, free < 0 && { color: C.spent }]}>{won(free)}</Text>
        </Row>
        <View style={{ marginTop: 8 }}>
          <Bar parts={[...parts, { label: '', value: Math.max(0, free), color: C.free }]} height={8} />
        </View>
      </Card>
    );

  if (preset.budget === 'donut')
    return (
      <Card onPress={() => ctx.go('Money')} testID="w-budget" tone={0}>
        <Row style={{ gap: 16 }}>
          <Donut parts={[...parts, { value: Math.max(0, free), color: C.free }]}>
            <Sub style={{ fontSize: 11 }}>쓸 수 있는 돈</Sub>
            <Text style={[s.body, s.num, { fontSize: 13 }, free < 0 && { color: C.spent }]}>{Math.round(free / 1000) / 10}만</Text>
          </Donut>
          <View style={{ flex: 1, gap: 4 }}>
            {parts.map((p) => (
              <Row key={p.label}>
                <Row style={{ gap: 6 }}>
                  <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: p.color }} />
                  <Sub>{p.label}</Sub>
                </Row>
                <Text style={[s.sub, s.num, { color: C.ink }]}>{won(p.value)}</Text>
              </Row>
            ))}
            <Row>
              <Row style={{ gap: 6 }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.free }} />
                <Sub>쓸 수 있는 돈</Sub>
              </Row>
              <Text style={[s.sub, s.num, { color: free < 0 ? C.spent : C.ink }]}>{won(free)}</Text>
            </Row>
          </View>
        </Row>
      </Card>
    );

  if (preset.budget === 'pass') {
    const stops = l.trip.stops ?? [];
    const to = stops[0]?.city ?? l.trip.name;
    const code = (x: string) => (CODES[x] ?? x.slice(0, 3)).toUpperCase();
    // 교통편에 맞는 그림 (Son 2026-12-17): 일정의 첫 교통 일정으로 고른다. 국내(제주 빼고)는 기본 기차
    const leg = l.itinerary.find((i) => i.category === '교통' && i.transport);
    const mode = leg?.transport ?? (stops[0]?.country === 'KR' && to !== '제주' ? 'KTX' : '항공');
    const ground = mode !== '항공';
    const PASS_ICON: Record<string, string> = { 항공: '✈️', SRT: '🚄', KTX: '🚄', 새마을: '🚆', 고속버스: '🚌', 자차: '🚗', 도보: '🚶' };
    const vehicle = PASS_ICON[mode] ?? (/버스/.test(mode) ? '🚌' : /기차|열차|SRT|KTX|ITX/.test(mode) ? '🚆' : /차|택시/.test(mode) ? '🚗' : '✈️');
    return (
      <Card onPress={() => ctx.go('Money')} testID="w-budget" tone={0} style={{ padding: 0, overflow: 'hidden' }}>
        <View style={{ padding: 16 }}>
          <Row>
            <Sub style={{ letterSpacing: 1 }}>TRAVEL ONE PASS</Sub>
            <Text style={{ color: C.accent, fontWeight: '800', fontSize: 12 }}>
              {ctx.ph.phase === 'during' ? `여행 중 · ${l.today + 1}/${l.trip.days}일` : when}
            </Text>
          </Row>
          <Row style={{ marginTop: 8 }}>
            <View>
              <Text style={[s.big, { fontSize: 30 }]}>{ground ? 'SEL' : 'ICN'}</Text>
              <Sub>서울</Sub>
            </View>
            <View style={{ alignItems: 'center' }} testID="pass-vehicle">
              <Row style={{ gap: 6 }}>
                <Text style={{ color: C.accentInk, fontSize: 14 }}>┈┈</Text>
                <Text style={{ fontSize: 26 }}>{vehicle}</Text>
                <Text style={{ color: C.accentInk, fontSize: 14 }}>┈┈</Text>
              </Row>
              <Text style={{ color: C.accentInk, fontSize: 11, fontWeight: '800' }}>{mode}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[s.big, { fontSize: 30 }]}>{code(to)}</Text>
              <Sub>{to}</Sub>
            </View>
          </Row>
        </View>
        {/* 탑승권 절취선 */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: C.bg, marginLeft: -8 }} />
          <View style={{ flex: 1, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: C.line }} />
          <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: C.bg, marginRight: -8 }} />
        </View>
        <View style={{ padding: 16 }}>
          <Sub>자유롭게 쓸 수 있는 돈</Sub>
          {freeText}
          <View style={{ marginTop: 8 }}>
            <Bar parts={[...parts, { label: '', value: Math.max(0, free), color: C.free }]} height={8} />
          </View>
          <View style={{ flexDirection: 'row', gap: 2, height: 26, marginTop: 12, overflow: 'hidden' }}>
            {Array.from({ length: 46 }, (_, i) => (
              <View key={i} style={{ width: [1, 2, 3, 1, 2][i % 5], backgroundColor: C.ink, opacity: 0.85 }} />
            ))}
          </View>
        </View>
      </Card>
    );
  }

  return (
    <Card onPress={() => ctx.go('Money')} testID="w-budget" tone={0}>
      <Sub>
        {when} · 자유롭게 쓸 수 있는 돈
      </Sub>
      {freeText}
      <Sub>
        남은 {daysLeft}일 동안 하루 {won(Math.max(0, Math.floor(free / daysLeft)))}씩 쓸 수 있어요
      </Sub>
      <View style={{ marginTop: 10 }}>
        <Bar parts={[...parts, { label: '', value: Math.max(0, free), color: C.free }]} height={10} />
      </View>
      {legend}
    </Card>
  );
}

/** 일정 하나의 그림: 교통이면 탈것(비행기·기차·버스·차·도보)에 맞추고, 아니면 분류대로 (Son 2026-12-17). */
export function itemIcon(i: { category: string; transport?: string; title: string }): string {
  const t = `${i.transport ?? ''} ${i.title}`;
  if (/항공|비행|✈|ICN|공항/.test(t)) return 'plane';
  if (/SRT|KTX|새마을|ITX|무궁화|기차|열차/.test(t)) return 'rail';
  if (/버스/.test(t)) return 'bus';
  if (/자차|택시|렌터카|자동차/.test(t)) return 'car';
  if (/도보/.test(i.transport ?? '') && i.category === '교통') return 'walk';
  return i.category === '식비' ? 'food' : i.category === '숙박' ? 'bed' : i.category === '교통' ? 'train' : i.category === '항공' ? 'plane' : 'ticket';
}

const CAT_ICON: Record<string, string> = { 식비: 'food', 쇼핑: 'bag', 교통: 'bus', 숙박: 'bed', 항공: 'plane', 관광: 'ticket', 입장료: 'ticket', 체험: 'ticket', 기타: 'card' };

const CODES: Record<string, string> = { 도쿄: 'TYO', 오사카: 'OSA', 삿포로: 'SPK', 후쿠오카: 'FUK', 교토: 'UKY', 방콕: 'BKK', 다낭: 'DAD', 타이베이: 'TPE', 파리: 'PAR', 런던: 'LON', 뉴욕: 'NYC', 홍콩: 'HKG', 싱가포르: 'SIN', 하노이: 'HAN', 세부: 'CEB', 괌: 'GUM', 오키나와: 'OKA', 나고야: 'NGO' };

function NextWidget({ ctx, half }: { ctx: Ctx; half: boolean }) {
  const { ledger: l } = useApp();
  const next = l.timeline().find((i) => i.day >= ctx.fromDay && !i.isPaid);
  if (!next)
    return (
      <Card testID="w-next" onPress={() => ctx.go('Plan')}>
        <Sub>다음 일정</Sub>
        <Text style={[s.body, { fontWeight: '700' }]}>남은 일정이 없어요</Text>
      </Card>
    );
  // 반칸이면 진한 카드 (파스텔 채움이면 옅은 색 카드)
  const pastel = C.cardKind === 'tinted';
  const inv = half && !pastel;
  return (
    <Card testID="w-next" onPress={() => ctx.go('Plan')} tone={2} style={inv ? { backgroundColor: C.btn, borderColor: C.btn, minHeight: 130 } : half ? { minHeight: 130 } : undefined}>
      {half ? (
        <View style={{ marginBottom: 8, alignSelf: 'flex-start' }}>
          <Ico name={itemIcon(next)} color={inv ? C.onBtn : undefined} />
        </View>
      ) : null}
      <Text style={[s.sub, inv && { color: mix(C.btn, C.onBtn, 0.6) }, !inv && { color: C.accentInk, fontWeight: '700' }]}>
        다음 · {next.day + 1}일차{next.time ? ` ${next.time}` : ''}
      </Text>
      <Text style={[s.body, { fontWeight: '800', fontSize: Math.round(17 * C.font), marginTop: 2 }, inv && { color: C.onBtn }]} numberOfLines={2}>
        {next.title}
      </Text>
      <Text style={[s.sub, inv && { color: mix(C.btn, C.onBtn, 0.75) }]} numberOfLines={2}>
        {itineraryMeta(next)}
        {next.estimatedCost ? ` · ${won(next.estimatedCost)}` : ''}
      </Text>
    </Card>
  );
}

function TimelineWidget({ ctx }: { ctx: Ctx }) {
  const route = useDayRoute(ctx);
  return (
    <Card testID="w-timeline" tone={3} onPress={() => ctx.go('Plan')}>
      <Row>
        <H>{ctx.ph.phase === 'during' ? '오늘 시간표' : `${route.day + 1}일차 시간표`}</H>
        <Sub>{route.list.length}곳</Sub>
      </Row>
      {route.list.length ? (
        route.list.slice(0, 6).map((i, k) => (
          <View key={i.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'stretch' }}>
            <Text style={[s.body, s.num, { width: 48, color: C.mute, paddingTop: 10 }]}>{i.time ?? '–'}</Text>
            <View style={{ width: 14, alignItems: 'center' }}>
              <View style={{ width: 2, flex: 1, backgroundColor: k ? C.line : 'transparent' }} />
              <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: C.accent, backgroundColor: i.isPaid ? C.accent : C.card }} />
              <View style={{ width: 2, flex: 1, backgroundColor: k < Math.min(6, route.list.length) - 1 ? C.line : 'transparent' }} />
            </View>
            <View style={{ flex: 1, marginVertical: 4, padding: 10, borderRadius: C.radiusSm, backgroundColor: C.tint }}>
              <Text style={[s.body, { fontWeight: '700' }]} numberOfLines={1}>
                {i.title}
              </Text>
              <Sub>
                {i.category}
                {i.estimatedCost ? ` · ${won(i.estimatedCost)}` : ''}
                {i.isPaid ? ' · 결제 완료' : ''}
              </Sub>
            </View>
          </View>
        ))
      ) : (
        <Sub>이날 일정이 없어요.</Sub>
      )}
    </Card>
  );
}

function PhotoTile({ name, city, emoji }: { name: string; city?: string; emoji: string }) {
  const p = usePhoto(name, city);
  return (
    <View style={{ width: 132 }}>
      <View style={{ width: 132, height: 96, borderRadius: C.radiusSm, overflow: 'hidden', backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }}>
        {p?.url ? <Image source={{ uri: p.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <Text style={{ fontSize: 30 }}>{emoji}</Text>}
      </View>
      <Text style={[s.sub, { color: C.ink, fontWeight: '700', marginTop: 4 }]} numberOfLines={1}>
        {name}
      </Text>
    </View>
  );
}

function PhotosWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const items = l.timeline().filter((i) => i.day >= ctx.fromDay && !i.isPaid && i.category !== '교통' && i.category !== '숙박').slice(0, 8);
  const city = stopForDay(l.trip, ctx.fromDay)?.city;
  return (
    <Card testID="w-photos">
      <H>남은 코스</H>
      {items.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {items.map((i) => (
            <PhotoTile key={i.id} name={i.title.replace(/^(점심|저녁|간식)\s*·\s*/, '')} city={city} emoji={i.category === '식비' ? '🍽️' : i.category === '쇼핑' ? '🛍️' : '📍'} />
          ))}
        </ScrollView>
      ) : (
        <Sub>남은 코스가 없어요.</Sub>
      )}
    </Card>
  );
}

function TodayWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l, forecast: f } = useApp();
  const { preset } = useStyle();
  const day = ctx.fromDay;
  const limit = l.budget.daily[l.dayIso(day)] ?? l.budget.defaultDaily;
  const spent = f.summary.byDay[day] ?? 0;
  const left = limit - spent;
  const showLeft = preset.todayBudget === 'left' && limit > 0;
  return (
    <Card testID="w-today" onPress={() => ctx.go('Money')} tone={3} style={[{ minHeight: 130 }, C.cardKind === 'flat' && { backgroundColor: C.tint, borderColor: C.tint }]}>
      <View style={{ marginBottom: 8, alignSelf: 'flex-start' }}>
        <Ico name="coin" />
      </View>
      <Sub>{showLeft ? '오늘 남은 돈' : '오늘 쓴 돈'}</Sub>
      <Text style={[s.body, s.num, { fontSize: Math.round(22 * C.font), marginTop: 2 }, showLeft && left < 0 && { color: C.spent }]}>{won(showLeft ? left : spent)}</Text>
      {limit > 0 ? (
        <>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: C.card, overflow: 'hidden', marginTop: 8 }}>
            <View style={{ width: `${Math.min(100, (spent / limit) * 100)}%`, height: '100%', backgroundColor: spent > limit ? C.spent : C.accent }} />
          </View>
          <Sub style={{ marginTop: 4 }}>하루 예산 {won(limit)}</Sub>
        </>
      ) : (
        <Sub>하루 예산을 정하면 남은 돈이 보여요</Sub>
      )}
    </Card>
  );
}

function QuickWidget({ ctx }: { ctx: Ctx }) {
  const btns: Array<[string, string, string]> = [
    ['➕', '결제 추가', 'Add'],
    ['📅', '일정', 'Plan'],
    ['💰', '예산', 'Money'],
    ['👥', '정산', 'Settlement'],
  ];
  return (
    <Card testID="w-quick">
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {btns.map(([e, label, to]) => (
          <Pressable key={to} onPress={() => ctx.go(to)} accessibilityRole="button" testID={`quick-${to}`} style={{ alignItems: 'center', gap: 4, flex: 1 }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 22 }}>{e}</Text>
            </View>
            <Text style={[s.sub, { color: C.ink, fontWeight: '700' }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

function WeatherWidget({ ctx, half }: { ctx: Ctx; half: boolean }) {
  const { ledger: l } = useApp();
  const st = stopForDay(l.trip, ctx.fromDay);
  const info = st ? cityInfoFor(st.country, st.city) : null;
  const w = useLiveWeather(st?.country, st?.city);
  const now = w.data ? weatherLabel(w.data.code) : null;
  const days = w.data ? tripForecast(w.data, l.trip.startDate, l.trip.days) : [];
  const reaches = forecastReaches(l.trip.startDate);
  const show = days.slice(ctx.ph.phase === 'during' ? Math.max(0, days.findIndex((d) => d.date >= new Date().toISOString().slice(0, 10))) : 0).slice(0, half ? 3 : 5);
  return (
    <Card testID="w-weather" tone={1} style={{ minHeight: 130 }} onPress={w.status === 'error' ? w.reload : undefined}>
      <Sub>{st?.city ?? '여행지'} 날씨</Sub>
      {now && w.data ? (
        <Row style={{ justifyContent: 'flex-start', gap: 6, marginTop: 2 }}>
          <Ico name={now.emoji} size={18} />
          <Text style={[s.body, s.num, { fontWeight: '900', fontSize: Math.round(22 * C.font) }]} testID="w-weather-now">
            {w.data.temp}°
          </Text>
          <Sub>지금 {now.text}</Sub>
        </Row>
      ) : (
        <Text style={{ fontSize: 26, marginTop: 2 }}>{w.status === 'loading' ? '⏳' : '🌤️'}</Text>
      )}
      {show.length ? (
        <View style={{ marginTop: 4, gap: 2 }} testID="w-weather-days">
          {show.map((d) => {
            const lb = weatherLabel(d.code);
            return (
              <Text key={d.date} style={[s.sub, s.num, { color: C.ink }]} numberOfLines={1}>
                {Number(d.date.slice(5, 7))}/{Number(d.date.slice(8, 10))} {lb.emoji} {d.min}~{d.max}°{d.rain != null && d.rain >= 30 ? ` ☔${d.rain}%` : ''}
              </Text>
            );
          })}
        </View>
      ) : (
        <Text style={[s.sub, { color: C.ink }]} numberOfLines={4}>
          {info?.weather ?? '여행지를 정하면 날씨를 알려 드려요.'}
        </Text>
      )}
      <Sub style={{ fontSize: 11, marginTop: 4 }}>
        {w.status === 'error' ? `${w.reason === 'offline' ? '인터넷 연결이 없어 날씨를 못 받았어요' : w.reason === 'city' ? '이 도시 날씨를 찾지 못했어요' : '날씨 서버가 답하지 않아요'} · 눌러서 다시` : w.status === 'loading' && !w.data ? '실시간 날씨 받는 중' : show.length ? '실시간 예보 · Open-Meteo' : reaches ? '실시간 · Open-Meteo' : '실제 예보는 출발 16일 전부터 나와요 · 위는 이맘때 평균'}
      </Sub>
    </Card>
  );
}

function RecentWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const { preset } = useStyle();
  const list = l
    .list({})
    .slice()
    .sort((a, b) => l.dateOf(b).localeCompare(l.dateOf(a)))
    .slice(0, 3);
  return (
    <Card testID="w-recent" tone={3} onPress={() => ctx.go('Transactions')}>
      <H>최근 결제</H>
      {list.length ? (
        list.map((t) => {
          const local = money(t.originalAmount, t.originalCurrency);
          const base = won(l.personalAmount(t));
          const krwFirst = preset.currencyFirst === 'krw';
          return (
            <Row key={t.transactionId} style={{ paddingVertical: 6, gap: 10 }}>
              <Ico name={CAT_ICON[l.categoryOf(t)] ?? 'card'} size={17} />
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontWeight: '700' }]} numberOfLines={1}>
                  {merchantLabel(l.merchantOf(t))}
                </Text>
                <Sub>{l.categoryOf(t)}</Sub>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[s.body, s.num]}>{krwFirst ? base : local}</Text>
                {t.originalCurrency !== l.trip.baseCurrency ? <Sub>{krwFirst ? local : base}</Sub> : null}
              </View>
            </Row>
          );
        })
      ) : (
        <Sub>아직 결제가 없어요. 카드 알림·영수증·직접 입력으로 모을 수 있어요.</Sub>
      )}
    </Card>
  );
}

function SettleWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const r = l.settlement();
  const name = (id: string) => l.trip.members.find((m) => m.id === id)?.name ?? id;
  const t = r.transfers[0];
  return (
    <Card testID="w-settle" onPress={() => ctx.go('Settlement')} tone={1} style={[{ minHeight: 130 }, C.cardKind === 'flat' && { backgroundColor: C.dark ? '#3a1f2a' : '#fde8ef', borderColor: 'transparent' }]}>
      <View style={{ marginBottom: 8, alignSelf: 'flex-start' }}>
        <Ico name="ppl" />
      </View>
      <Sub>정산</Sub>
      {l.trip.members.length < 2 ? (
        <Text style={[s.body, { fontWeight: '700' }]}>동행자를 초대하면 누가 얼마 보낼지 계산해요</Text>
      ) : t ? (
        <>
          <Text style={[s.body, { fontWeight: '800' }]}>
            {name(t.from)} → {name(t.to)}
          </Text>
          <Text style={[s.body, s.num, { fontSize: Math.round(18 * C.font) }]}>{won(t.amount)}</Text>
          {r.transfers.length > 1 ? <Sub>외 {r.transfers.length - 1}건</Sub> : null}
        </>
      ) : (
        <Text style={[s.body, { fontWeight: '700' }]}>주고받을 돈이 없어요</Text>
      )}
    </Card>
  );
}

function ReviewWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const n = l.summary().needsReviewCount;
  return (
    <Card testID="w-review" onPress={() => ctx.go('Review')} style={n ? { backgroundColor: C.reviewBg, borderColor: C.scheduled } : undefined}>
      <Row>
        <Text style={[s.body, { fontWeight: '700' }]}>🔎 확인할 결제</Text>
        <Text style={[s.body, { fontWeight: '800', color: n ? C.ink : C.mute }]}>{n ? `${n}건 ›` : '없음'}</Text>
      </Row>
    </Card>
  );
}

export function GuideWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const [open, setOpen] = useState(true);
  const steps = [
    { done: true, title: '여행 만들기', text: '나라·도시, 날짜, 동행자', to: 'TripSetup', params: { edit: true } },
    { done: l.itinerary.some((i) => i.time || i.estimatedCost > 0), title: '도시별 일정 고르기', text: '앱이 항공·호텔·맛집 코스를 짜 주면 골라요', to: 'AutoPlan', params: { fromTrip: true } },
    { done: l.budget.total > 0, title: '예산 정하기', text: '개인 예산 또는 일행 전체 예산', to: 'Budget' },
    { done: l.list({}).length > 0, title: '결제 모으기', text: '영수증 찍기·고르기 또는 직접 입력', to: 'Add', params: { receipt: true } },
    { done: l.trip.members.length > 1, title: '동행자와 정산하기', text: '초대 코드로 함께 기록하고 나누기', to: 'Settlement' },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  return (
    <View style={{ gap: 12 }}>
      <Card testID="home-guide">
        <Row>
          <H>Travel One 이렇게 써요</H>
          <Pressable onPress={() => setOpen((v) => !v)} hitSlop={8} accessibilityRole="button" testID="home-guide-toggle">
            <Sub>
              {doneCount}/{steps.length} {open ? '접기' : '펼치기'}
            </Sub>
          </Pressable>
        </Row>
        {open
          ? steps.map((x, i) => (
              <Pressable key={x.title} onPress={() => ctx.go(x.to, x.params)} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, alignItems: 'center' }} accessibilityRole="button" testID={`home-step-${i}`}>
                <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: x.done ? C.free : C.soft }}>
                  <Text style={{ color: x.done ? '#fff' : C.ink, fontWeight: '800', fontSize: 13 }}>{x.done ? '✓' : i + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '700' }, x.done && { color: C.mute }]}>{x.title}</Text>
                  <Sub>{x.text}</Sub>
                </View>
                <Text style={{ color: C.mute }}>›</Text>
              </Pressable>
            ))
          : null}
      </Card>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} testID="home-tips">
        {TIPS.map((t) => (
          <Pressable key={t.title} onPress={() => ctx.go(t.to, t.params)} testID={`home-tip-${t.to}`} style={[s.card, { width: 220, padding: 14 }]} accessibilityRole="button">
            <Text style={{ fontSize: 24 }}>{t.emoji}</Text>
            <Text style={[s.body, { fontWeight: '800', marginTop: 4 }]}>{t.title}</Text>
            <Sub>{t.text}</Sub>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function RecsWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l, refresh, showToast } = useApp();
  const [openOffer, setOpenOffer] = useState<string | null>(null);
  const recs = useMemo(() => recommend(l.trip, { limit: 6 }), [l.trip]);
  const addToPlan = (r: Recommendation) => {
    const stop = (l.trip.stops ?? []).find((x) => x.city === r.city) ?? (l.trip.stops ?? []).find((x) => x.country === r.country);
    const day = stop ? stop.startDay + (r.kind === 'activity' && stop.nights > 0 ? 1 : 0) : ctx.fromDay;
    const cost = (r.priceFrom ?? 0) * (r.kind === 'stay' ? Math.max(1, stop?.nights ?? r.nights ?? 1) : 1);
    l.addItineraryItem({ day: Math.min(day, l.trip.days - 1), title: r.title, category: r.category, estimatedCost: cost, place: r.city, essential: false });
    refresh();
    showToast({ text: `${Math.min(day, l.trip.days - 1) + 1}일차 일정에 넣었어요 (예상 ${won(cost)})` });
  };
  return (
    <Card testID="home-recs">
      <Row>
        <H>추천 여행·숙소</H>
        <Text style={[s.chipText, { color: C.mute, borderWidth: 1, borderColor: C.line, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }]}>광고</Text>
      </Row>
      <Sub>이번 여행지에 맞는 숙소·패키지·체험을 골라 보여 줘요. 지금은 광고 연결 전이라 예시 상품이에요.</Sub>
      {recs.map((r) => {
        const open = openOffer === r.id;
        const canPlan = r.kind !== 'destination' && r.kind !== 'package' && (l.trip.stops ?? []).some((x) => x.country === r.country);
        return (
          <Pressable key={r.id} onPress={() => setOpenOffer(open ? null : r.id)} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.soft, marginTop: 8 }} accessibilityRole="button" testID={`rec-${r.id}`}>
            <View style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 28 }}>{r.emoji}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Sub>
                {r.reason} · {KIND[r.kind]}
              </Sub>
              <Text style={[s.body, { fontWeight: '700' }]}>{r.title}</Text>
              <Sub>{r.subtitle}</Sub>
              {r.priceFrom ? (
                <Text style={[s.sub, { color: C.ink, fontWeight: '700', marginTop: 2 }]}>
                  1인 {won(r.priceFrom)}부터{r.nights ? ` · ${r.nights}박` : ''}
                </Text>
              ) : null}
              {open ? (
                <View style={{ marginTop: 8, gap: 6 }}>
                  <Sub>광고주: {r.sponsor} · 실제 상품·가격이 아니에요. 광고가 연결되면 예약은 상품 사이트에서 하고, 앱은 사이트로 안내만 해요.</Sub>
                  <Row style={{ gap: 8 }}>
                    {canPlan ? (
                      <View style={{ flex: 1 }}>
                        <Button small kind="secondary" title="일정에 넣기" onPress={() => addToPlan(r)} testID={`rec-plan-${r.id}`} />
                      </View>
                    ) : null}
                    <View style={{ flex: 1 }}>
                      <Button small kind="ghost" title="사이트에서 보기 (준비 중)" onPress={() => {}} disabled />
                    </View>
                  </Row>
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
      <Sub style={{ marginTop: 8 }}>추천은 여행지(나라·도시)만 보고 이 휴대폰에서 골라요. 결제 내역·동행자 같은 개인 정보는 광고에 쓰지 않아요.</Sub>
    </Card>
  );
}

const KIND: Record<Recommendation['kind'], string> = { destination: '여행지', stay: '숙소', package: '패키지', activity: '체험' };
