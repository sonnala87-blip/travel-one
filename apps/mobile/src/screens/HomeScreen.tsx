/**
 * 지금 여행: 고른 스타일(프리셋)대로 위쪽(제목·여행지 사진·오늘 동선 지도)과 카드를 그린다.
 * 카드는 프리셋의 widgets 순서대로. 바둑판(벤토) 배치면 반칸 카드(다음 일정·날씨·오늘 쓴 돈·정산)를 2열로.
 * 화면을 길게 누르면 편집 모드: 카드 켜고 끄기, 순서 바꾸기.
 */
import { merchantLabel } from '@travel-one/core';
import React, { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { cityInfoFor, forecastReaches, recommend, stopForDay, tripForecast, tripPhase, weatherLabel, type Recommendation } from '@travel-one/core';
import { useLiveWeather } from '../weather';
import { useApp } from '../store';
import { useMemories } from '../memories';
import { useStyle } from '../style/StyleProvider';
import { WIDGETS, type WidgetId } from '../style/presets';
import { money, won } from '../format';
import { Bar, Button, Card, Fold, H, Ico, Line, NUM_FONT, Row, Screen, Sub, s } from '../ui/kit';
import { navTo } from '../navLinks';
import { isTransportItem } from '../bookingState';
import { RouteButton } from '../ui/RouteButton';
import { useTabHeader } from '../ui/TabHeader';
import { BigTime, Cut, IconLine, Panel, transportIcon } from '../ui/skin';
import { HelpButton } from '../ui/Coach';
import { useHeadInk } from '../ui/headInk';
import { MenuButton } from '../ui/MenuButton';
import Ionicons from '@expo/vector-icons/Ionicons';
import { C, mix } from '../ui/theme';
import { RouteMap, Donut } from '../ui/RouteMap';
import { usePhoto } from '../ui/RefPhoto';
import { detailTargets } from '../tripStops';
import { itineraryMeta } from './ItineraryScreen';
import { WidgetEditor } from './StyleScreen';
import { RecapPrompt } from './RecapScreen';
import { TripMenu } from '../ui/TripMenu';

type Go = (name: string, params?: object) => void;
const POSTER = require('../../assets/media/sapporo-poster.jpg');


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
  const inTab = useRoute().name === 'Home';
  const fold = preset.layout === 'fold';
  useTodayHeader(ctx, inTab && fold);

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
      {fold && inTab && preset.top === 'greet' ? null : (
        <Pressable onLongPress={() => setEditing(true)} delayLongPress={450} accessibilityHint="길게 누르면 카드 편집" testID="home-top">
          <Top ctx={ctx} />
        </Pressable>
      )}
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
      {fold ? (
        <Pressable onLongPress={() => setEditing(true)} delayLongPress={450} accessibilityHint="길게 누르면 카드 편집">
          <FoldHome ctx={ctx} widgets={widgets} />
        </Pressable>
      ) : null}
      {(fold ? [] : rows).map((r) => (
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
      {!editing && !fold ? <Sub style={{ textAlign: 'center' }}>화면을 길게 누르면 카드를 켜고 끄거나 순서를 바꿀 수 있어요.</Sub> : null}
    </Screen>
  );
}

/** '오늘' 탭 머리: 오늘 처음 갈 곳과 날씨 한 줄. */
function useTodayHeader(ctx: Ctx, active: boolean) {
  const { ledger: l } = useApp();
  const { when, city } = useWhen(ctx);
  const st = stopForDay(l.trip, ctx.fromDay);
  // 승차권·첫 장 모양: 여행 중에는 '도쿄 2일차'만 크게, 날씨는 오른쪽에
  const skin = C.skin !== 'plain';
  const w = useLiveWeather(skin ? undefined : st?.country, st?.city);
  const next = nextItem(l.timeline(), ctx.fromDay);
  const place = next && next.day === ctx.fromDay ? shortPlace(next) : undefined;
  const title = ctx.ph.phase === 'before' ? `떠나기 ${ctx.ph.daysUntil}일 전이에요` : ctx.ph.phase === 'after' ? '여행은 어떠셨어요?' : place ? `오늘은 ${place}부터` : `${city ?? l.trip.name} ${when}`;
  const now = w.data ? `${w.data.temp}° ${weatherLabel(w.data.code).text}` : '';
  const scope = useRoute().key;
  const { structure } = useStyle();
  const right = () => (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
      <HeadWeather country={st?.country} city={st?.city} short={structure.id === 'classic'} />
      <HelpButton scope={scope} />
      {/* 다른 구조는 아래 '더 보기' 탭이 같은 메뉴다 */}
      {structure.id === 'classic' ? <MenuButton scope={scope} /> : null}
    </View>
  );
  useTabHeader(
    skin
      ? { title: ctx.ph.phase === 'during' ? `${city ?? l.trip.name} ${when}` : title, sub: ctx.ph.phase === 'during' ? undefined : (city ?? l.trip.name), right }
      : { title, sub: [[city ?? l.trip.name, ctx.ph.phase === 'during' && place ? when : ''].filter(Boolean).join(' '), now].filter(Boolean).join(', ') },
    active,
  );
}

/** 머리 오른쪽 날씨. 늦게 받아도 스스로 다시 그리도록 여기서 직접 받는다 (머리는 제목이 바뀔 때만 다시 그려진다). */
function HeadWeather({ country, city, short }: { country?: string; city?: string; /** 버튼이 많은 머리에서는 기온만 */ short?: boolean }) {
  const ink = useHeadInk() ?? C.ink;
  const { data } = useLiveWeather(country, city);
  if (!data) return null;
  const { code } = data;
  const text = `${data.temp}° ${weatherLabel(code).text}`;
  const icon = code <= 1 ? 'sunny-outline' : code <= 3 ? 'partly-sunny-outline' : code <= 48 ? 'cloud-outline' : /눈/.test(text) ? 'snow-outline' : 'rainy-outline';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Ionicons name={icon} size={20} color={ink} />
      <Text style={{ color: ink, fontSize: Math.round(15 * C.font) }} accessibilityLabel={text}>{short ? `${data.temp}°` : text}</Text>
    </View>
  );
}

const nextItem = <T extends { day: number; isPaid?: boolean }>(list: T[], from: number) => list.find((i) => i.day >= from && !i.isPaid);
const shortPlace = (i: { title: string; place?: string }) => (i.place ?? i.title).replace(/^(점심|저녁|간식)\s*·\s*/, '').replace(/\s*\([^)]*\)\s*$/, '');

/** 간단히 보기: 다음 일정과 오늘 쓸 돈만 크게, 나머지는 한 줄로 접는다. 카드 켜고 끄기·순서는 그대로 따른다. */
function FoldHome({ ctx, widgets }: { ctx: Ctx; widgets: WidgetId[] }) {
  const { ledger: l } = useApp();
  const review = l.summary().needsReviewCount;
  const { preset } = useStyle();
  // 꾸미기에서 '맨 위 카드'를 따로 고르면 접지 않고 그 모양으로 보여 준다
  const bigBudget = preset.budget !== 'pass';
  const BIG: WidgetId[] = ['next', 'todaySpent', 'quick', ...(bigBudget ? (['budget'] as const) : [])];
  const big = widgets.filter((w) => BIG.includes(w));
  const rows = widgets.filter((w) => !BIG.includes(w) && w !== 'guide' && w !== 'recs' && w !== 'review');
  return (
    <View style={{ gap: C.gap }}>
      {widgets.includes('review') && review ? (
        <Panel testID="w-review" onPress={() => ctx.go('Review')} line={false}>
          <Row>
            <Text style={[s.body, { fontWeight: '600' }]}>확인할 결제가 {review}건 있어요</Text>
            <Text style={[s.body, { color: C.accentInk, fontWeight: '700' }]}>확인하기</Text>
          </Row>
        </Panel>
      ) : null}
      {big.map((w) => (w === 'next' ? <NextFocus key={w} ctx={ctx} /> : w === 'todaySpent' ? <TodayMoney key={w} ctx={ctx} /> : w === 'budget' ? <Widget key={w} id="budget" ctx={ctx} half={false} /> : <QuickWidget key={w} ctx={ctx} />))}
      {rows.length ? (
        <Panel style={{ paddingVertical: 4 }} testID="home-folds">
          {rows.map((w, i) => (
            <FoldRow key={w} id={w} ctx={ctx} last={i === rows.length - 1} />
          ))}
        </Panel>
      ) : null}
      {widgets.includes('recs') ? <RecsWidget ctx={ctx} /> : null}
      {widgets.includes('guide') ? <GuideWidget ctx={ctx} /> : null}
    </View>
  );
}

/** 다음 일정 하나를 크게 + 길찾기. 같은 날 뒤에 이어지는 일정은 한 줄씩 두 개까지. */
export function NextFocus({ ctx }: { ctx: Ctx }) {
  const { ledger: l } = useApp();
  const next = nextItem(l.timeline(), ctx.fromDay);
  if (!next)
    return (
      <Panel testID="w-next" line={false}>
        <Text style={[s.body, { fontWeight: '700' }]}>{l.itinerary.length ? '남은 일정이 없어요' : '아직 일정이 없어요'}</Text>
        <View style={{ marginTop: 12 }}>
          <Button title={l.itinerary.length ? '일정 보기' : '일정 만들기'} onPress={() => ctx.go('Plan')} testID="next-plan" />
        </View>
      </Panel>
    );
  const st = stopForDay(l.trip, next.day);
  const list = l.timeline().filter((i) => i.day === next.day);
  const k = list.findIndex((i) => i.id === next.id);
  const t = detailTargets(l.timeline(), next.day, { country: st?.country, city: st?.city, snap: ctx.places })[k];
  const after = list.slice(k + 1).filter((i) => !i.isPaid).slice(0, 2);
  const today = ctx.ph.phase === 'during' && next.day === ctx.fromDay;
  // 위치를 모르면 이름으로 길을 찾는다
  const samePoint = !t || (!t.guess && t.from.lat === t.stop.lat && t.from.lng === t.stop.lng);
  const route =
    !t || t.flight || samePoint ? (
      <Button title="일정 보기" icon="arrow-forward" onPress={() => ctx.go('Plan')} testID="next-plan" />
    ) : (
      <RouteButton from={t.from} to={navTo(t)} mode={t.stop.travel?.mode ?? (/도보|걸어/.test(next.transport ?? '') ? '도보' : /택시|자차|렌터카|자동차/.test(next.transport ?? '') ? '택시' : '대중교통')} testID="next-route" />
    );
  if (C.skin !== 'plain')
    return (
      <View>
        <Panel testID="w-next" line={false} style={{ paddingTop: C.skin === 'cover' ? 6 : 16 }}>
          {today ? null : <Text style={{ color: C.accentInk, fontWeight: '700', fontSize: Math.round(15 * C.font) }}>{next.day + 1}일차 첫 일정</Text>}
          {next.time ? <BigTime>{next.time}</BigTime> : null}
          <Text style={{ fontSize: Math.round(27 * C.font), lineHeight: Math.round(38 * C.font), fontWeight: '800', color: C.ink }}>{next.title}</Text>
          {next.place && next.place !== next.title ? <IconLine text={next.place} /> : null}
          {next.transport ? <IconLine icon={transportIcon(next.transport)} text={t?.flight ? next.transport : `${next.transport}${josaRo(next.transport)} 이동`} /> : null}
          <Cut />
          {route}
        </Panel>
        {after.length ? (
          <Pressable onPress={() => ctx.go('Plan')} accessibilityRole="button" testID="next-after" style={({ pressed }) => ({ marginTop: C.gap, paddingHorizontal: C.skin === 'cover' ? 8 : 20, paddingVertical: C.skin === 'cover' ? 18 : 10, gap: 14, borderTopWidth: C.skin === 'cover' ? 1 : 0, borderTopColor: C.line, opacity: pressed ? 0.6 : 1 })}>
            {after.map((i) => (
              <View key={i.id} style={{ flexDirection: 'row', gap: 20 }}>
                <Text style={[s.body, s.num, { minWidth: Math.round(46 * C.font) }]}>{i.time ?? '–'}</Text>
                <Text style={[s.body, { flex: 1, fontWeight: '700', fontSize: Math.round(18 * C.font) }]} numberOfLines={1}>
                  {i.title}
                </Text>
              </View>
            ))}
          </Pressable>
        ) : null}
      </View>
    );
  return (
    <Card testID="w-next">
      <Text style={{ color: C.accentInk, fontWeight: '700', fontSize: Math.round(15 * C.font) }}>{today ? '다음 일정' : `${next.day + 1}일차 첫 일정`}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, marginTop: 6 }}>
        {next.time ? <Text style={{ fontFamily: NUM_FONT, fontSize: Math.round(30 * C.font), fontWeight: '800', color: C.ink, fontVariant: ['tabular-nums'] }}>{next.time}</Text> : null}
        <Text style={{ fontSize: Math.round(20 * C.font), lineHeight: Math.round(28 * C.font), fontWeight: '700', color: C.ink, flexShrink: 1 }}>{next.title}</Text>
      </View>
      <Text style={[s.body, { color: C.mute, marginTop: 4 }]}>{[next.place, next.transport && !t?.flight ? `${next.transport}${josaRo(next.transport)} 이동` : next.transport].filter(Boolean).join(', ')}</Text>
      <View style={{ marginTop: 14 }}>
        {route}
      </View>
      {after.length ? (
        <Pressable onPress={() => ctx.go('Plan')} accessibilityRole="button" testID="next-after" style={{ marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line, gap: 6 }}>
          {after.map((i) => (
            <View key={i.id} style={{ flexDirection: 'row', gap: 14 }}>
              <Text style={[s.body, s.num, { minWidth: 48 }]}>{i.time ?? '–'}</Text>
              <Text style={[s.body, { flex: 1 }]} numberOfLines={1}>
                {i.title}
              </Text>
            </View>
          ))}
        </Pressable>
      ) : null}
    </Card>
  );
}

/** '지하철로', '버스로', '도보로', '항공편으로' */
function josaRo(w: string): string {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return '로';
  const jong = c % 28;
  return jong === 0 || jong === 8 ? '로' : '으로';
}

function TodayMoney({ ctx }: { ctx: Ctx }) {
  const { ledger: l, forecast: f } = useApp();
  const { preset } = useStyle();
  const limit = l.budget.daily[l.dayIso(ctx.fromDay)] ?? l.budget.defaultDaily;
  const spent = f.summary.byDay[ctx.fromDay] ?? 0;
  const showLeft = preset.todayBudget === 'left';
  const value = !showLeft ? spent : limit > 0 ? limit - spent : f.summary.freeToSpend;
  const label = !showLeft ? '오늘 쓴 돈' : limit > 0 ? (ctx.ph.phase === 'during' ? '오늘 쓸 수 있는 돈' : '하루에 쓸 수 있는 돈') : '더 쓸 수 있는 돈';
  return (
    <Panel testID="w-today" onPress={() => ctx.go('Money')} style={C.skin === 'cover' ? { paddingVertical: 24 } : null}>
      <Row style={{ gap: 12 }}>
        <Text style={[s.body, { flexShrink: 1 }]}>{label}</Text>
        <Text style={{ flexShrink: 0, fontFamily: NUM_FONT, fontSize: Math.round(24 * C.font), fontWeight: '800', color: showLeft && value < 0 ? C.spent : C.ink, fontVariant: ['tabular-nums'] }}>{won(value)}</Text>
      </Row>
    </Panel>
  );
}

function FoldRow({ id, ctx, last }: { id: WidgetId; ctx: Ctx; last: boolean }) {
  const { ledger: l, forecast: f } = useApp();
  const { preset } = useStyle();
  const st = stopForDay(l.trip, ctx.fromDay);
  const w = useLiveWeather(id === 'weather' ? st?.country : undefined, id === 'weather' ? st?.city : undefined);
  const route = useDayRoute(ctx);
  const more = (title: string, to: string) => (
    <View style={{ marginTop: 8 }}>
      <Button small kind="secondary" title={title} onPress={() => ctx.go(to)} testID={`fold-go-${id}`} />
    </View>
  );
  if (id === 'recent') {
    const all = l.list({});
    const list = all.slice().sort((a, b) => l.dateOf(b).localeCompare(l.dateOf(a))).slice(0, 3);
    return (
      <Fold title="최근 결제" icon="wallet-outline" summary={all.length ? `${all.length}건` : '없음'} last={last} testID="fold-recent">
        {list.map((t) => (
          <Line key={t.transactionId} label={merchantLabel(l.merchantOf(t))} value={preset.currencyFirst === 'krw' ? won(l.personalAmount(t)) : money(t.originalAmount, t.originalCurrency)} />
        ))}
        {list.length ? more('결제 모두 보기', 'Transactions') : <Sub>카드 알림, 영수증, 직접 입력으로 모을 수 있어요.</Sub>}
      </Fold>
    );
  }
  if (id === 'weather') {
    const info = st ? cityInfoFor(st.country, st.city) : null;
    const today = l.dayIso(ctx.fromDay);
    const days = w.data ? tripForecast(w.data, l.trip.startDate, l.trip.days).filter((d) => ctx.ph.phase !== 'during' || d.date >= today) : [];
    const first = days[1] ?? days[0];
    return (
      <Fold title="날씨 예보" icon="partly-sunny-outline" summary={first ? `${md(first.date)} ${first.min}~${first.max}°` : w.data ? `지금 ${w.data.temp}°` : w.status === 'loading' ? '받는 중' : ''} last={last} testID="fold-weather">
        {days.slice(0, 5).map((d) => (
          <Line key={d.date} label={md(d.date)} value={`${weatherLabel(d.code).text} ${d.min}~${d.max}°${d.rain != null && d.rain >= 30 ? `, 비 ${d.rain}%` : ''}`} />
        ))}
        {!days.length ? <Sub>{info?.weather ?? '여행지를 정하면 날씨를 알려 드려요.'}</Sub> : null}
        {w.status === 'error' ? (
          <View style={{ marginTop: 8 }}>
            <Button small kind="secondary" title="날씨 다시 받기" onPress={w.reload} testID="weather-retry" />
          </View>
        ) : (
          <Sub style={{ marginTop: 6 }}>{days.length ? '실시간 예보, Open-Meteo' : forecastReaches(l.trip.startDate) ? '실시간, Open-Meteo' : '실제 예보는 출발 16일 전부터 나와요. 위는 이맘때 평균이에요.'}</Sub>
        )}
      </Fold>
    );
  }
  if (id === 'budget') {
    const sm = f.summary;
    const to = l.trip.stops?.[0]?.city ?? l.trip.name;
    const leg = l.itinerary.find((i) => i.day === 0 && i.transport && isTransportItem(i));
    return (
      <Fold title="탑승권" icon="airplane-outline" summary={`서울 → ${to}`} last={last} testID="fold-budget">
        <Line label="가는 편" value={[leg?.transport ?? '아직 안 정함', leg ? `${leg.day + 1}일차 ${leg.time ?? ''}`.trim() : ''].filter(Boolean).join(', ')} />
        <Line label="여행 전체에서 더 쓸 수 있는 돈" value={won(sm.freeToSpend)} warn={sm.freeToSpend < 0} />
        <Line label="쓴 돈" value={won(sm.actualSpent)} />
        <Line label="결제 예정과 남은 일정" value={won(sm.scheduled + sm.essentialUpcoming)} />
        {more('지갑에서 자세히', 'Money')}
      </Fold>
    );
  }
  if (id === 'settle') {
    const r = l.settlement();
    const name = (x: string) => l.trip.members.find((m) => m.id === x)?.name ?? x;
    return (
      <Fold title="정산" icon="people-outline" summary={l.trip.members.length < 2 ? '혼자 여행' : r.transfers.length ? `${r.transfers.length}건` : '주고받을 돈 없음'} last={last} testID="fold-settle">
        {r.transfers.map((x, i) => (
          <Line key={i} label={`${name(x.from)} → ${name(x.to)}`} value={won(x.amount)} />
        ))}
        {!r.transfers.length ? <Sub>{l.trip.members.length < 2 ? '동행자를 초대하면 누가 얼마 보낼지 계산해요.' : '지금은 주고받을 돈이 없어요.'}</Sub> : null}
        {more('함께 쓴 돈 보기', 'Settlement')}
      </Fold>
    );
  }
  if (id === 'timeline')
    return (
      <Fold icon="time-outline" title={ctx.ph.phase === 'during' ? '오늘 시간표' : `${route.day + 1}일차 시간표`} summary={`${route.list.length}곳`} last={last} testID="fold-timeline">
        {route.list.map((i) => (
          <Line key={i.id} label={i.time ?? '–'} value={i.title} />
        ))}
        {more('일정 보기', 'Plan')}
      </Fold>
    );
  if (id === 'photos') {
    const items = l.timeline().filter((i) => i.day >= ctx.fromDay && !i.isPaid && i.category !== '교통' && i.category !== '숙박').slice(0, 8);
    return (
      <Fold title="남은 코스 사진" icon="images-outline" summary={`${items.length}곳`} last={last} testID="fold-photos">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {items.map((i) => (
            <PhotoTile key={i.id} name={shortPlace({ title: i.title })} city={st?.city} emoji={i.category === '식비' ? '🍽️' : i.category === '쇼핑' ? '🛍️' : '📍'} />
          ))}
        </ScrollView>
      </Fold>
    );
  }
  return null;
}
const md = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;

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
  const nav = useNavigation();
  // 지운 뒤에는 이 여행 화면에 머무르지 않고 앞 화면으로
  const more = (light?: boolean) => <TripMenu tripId={l.trip.tripId} tripName={l.trip.name} light={light} testID="home-trip-more" onDeleted={() => nav.canGoBack() && nav.goBack()} />;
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
        <View style={{ position: 'absolute', top: 8, right: 8, zIndex: 1 }}>{more(true)}</View>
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
          <Row style={{ alignItems: 'flex-start' }}>
            <Sub style={{ flex: 1 }}>
              {l.trip.name} · {when}
            </Sub>
            {more()}
          </Row>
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
      <Row style={{ alignItems: 'flex-start' }}>
        <Sub style={{ flex: 1 }}>
          {when}
          {city ? ` · ${city}` : ''}
        </Sub>
        {more()}
      </Row>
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
    { label: '쓴 돈', value: sm.actualSpent, color: C.bars[0] },
    { label: '결제 예정', value: sm.scheduled, color: C.bars[1] },
    { label: '남은 일정', value: sm.essentialUpcoming, color: C.bars[2] },
    { label: '비상금', value: sm.reserve, color: C.bars[3] },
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
          <Bar parts={[...parts, { label: '', value: Math.max(0, free), color: C.bars[4] }]} height={8} />
        </View>
      </Card>
    );

  if (preset.budget === 'donut')
    return (
      <Card onPress={() => ctx.go('Money')} testID="w-budget" tone={0}>
        <Row style={{ gap: 16 }}>
          <Donut parts={[...parts, { value: Math.max(0, free), color: C.bars[4] }]}>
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
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: C.bars[4] }} />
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
    const PASS_ICON: Record<string, string> = { 항공: '✈️', SRT: '🚄', KTX: '🚄', 새마을: '🚆', 고속버스: '🚌', 자차: '🚗', 도보: '🚶', 배: '⛴️' };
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
            <Bar parts={[...parts, { label: '', value: Math.max(0, free), color: C.bars[4] }]} height={8} />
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
        <Bar parts={[...parts, { label: '', value: Math.max(0, free), color: C.bars[4] }]} height={10} />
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
  const show = days.slice(ctx.ph.phase === 'during' ? Math.max(0, days.findIndex((d) => d.date >= l.dayIso(ctx.fromDay))) : 0).slice(0, half ? 3 : 5);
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
  const steps = [
    { done: true, title: '여행 만들기', text: '나라·도시, 날짜, 동행자', to: 'TripSetup', params: { edit: true } },
    { done: l.itinerary.some((i) => i.time || i.estimatedCost > 0), title: '도시별 일정 고르기', text: '앱이 항공·호텔·맛집 코스를 짜 주면 골라요', to: 'AutoPlan', params: { fromTrip: true } },
    { done: l.budget.total > 0, title: '예산 정하기', text: '개인 예산 또는 일행 전체 예산', to: 'Budget' },
    { done: l.list({}).length > 0, title: '결제 모으기', text: '영수증 찍기·고르기 또는 직접 입력', to: 'Add', params: { receipt: true } },
    { done: l.trip.members.length > 1, title: '동행자와 정산하기', text: '초대 코드로 함께 기록하고 나누기', to: 'Settlement' },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  return (
    <Panel testID="home-guide" style={{ paddingVertical: 2 }}>
      <Fold icon="help-circle-outline" title="Travel One 이렇게 써요" summary={doneCount === steps.length ? `${steps.length}단계 완료` : `${steps.length}단계 중 ${doneCount}단계`} last testID="home-guide-toggle">
        {steps.map((x, i) => (
          <Pressable key={x.title} onPress={() => ctx.go(x.to, x.params)} style={{ flexDirection: 'row', gap: 12, paddingVertical: 8, alignItems: 'center' }} accessibilityRole="button" testID={`home-step-${i}`}>
            <Text style={[s.body, s.num, { width: 22, color: x.done ? C.mute : C.accentInk }]}>{x.done ? '✓' : i + 1}</Text>
            <View style={{ flex: 1 }}>
              <Text style={[s.body, { fontWeight: '600' }, x.done && { color: C.mute }]}>{x.title}</Text>
              {x.done ? null : <Sub>{x.text}</Sub>}
            </View>
          </Pressable>
        ))}
      </Fold>
    </Panel>
  );
}

export function RecsWidget({ ctx }: { ctx: Ctx }) {
  const { ledger: l, refresh, showToast } = useApp();
  const [openOffer, setOpenOffer] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const recs = useMemo(() => recommend(l.trip, { limit: 6 }), [l.trip]);
  const addToPlan = (r: Recommendation) => {
    const stop = (l.trip.stops ?? []).find((x) => x.city === r.city) ?? (l.trip.stops ?? []).find((x) => x.country === r.country);
    const day = stop ? stop.startDay + (r.kind === 'activity' && stop.nights > 0 ? 1 : 0) : ctx.fromDay;
    const cost = (r.priceFrom ?? 0) * (r.kind === 'stay' ? Math.max(1, stop?.nights ?? r.nights ?? 1) : 1);
    l.addItineraryItem({ day: Math.min(day, l.trip.days - 1), title: r.title, category: r.category, estimatedCost: cost, place: r.city, essential: false });
    refresh();
    showToast({ text: `${Math.min(day, l.trip.days - 1) + 1}일차 일정에 넣었어요 (예상 ${won(cost)})` });
  };
  const shown = all ? recs : recs.slice(0, 2);
  const divider = { borderTopWidth: 1, borderTopColor: C.line } as const;
  // 승차권·첫 장 모양에서는 카드 없이 화면 바탕에 바로 놓는다
  const skin = C.skin !== 'plain';
  const Box = skin ? View : Card;
  return (
    <Box testID="home-recs" style={skin ? { paddingHorizontal: 8, paddingTop: 6 } : { paddingBottom: 6 }}>
      <Row style={{ marginBottom: 10 }}>
        <Text style={[s.h, { marginBottom: 0 }, skin && { fontSize: Math.round(24 * C.font), lineHeight: Math.round(34 * C.font), fontWeight: '800' }]}>추천 여행·숙소</Text>
        <Sub>광고 · 예시</Sub>
      </Row>
      {shown.map((r, n) => {
        const open = openOffer === r.id;
        const canPlan = r.kind !== 'destination' && r.kind !== 'package' && (l.trip.stops ?? []).some((x) => x.country === r.country);
        return (
          <View key={r.id} style={skin && !n ? null : divider}>
            <Pressable onPress={() => setOpenOffer(open ? null : r.id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: skin ? 14 : 10, paddingVertical: skin ? 15 : 11, opacity: pressed ? 0.6 : 1 })} accessibilityRole="button" accessibilityState={{ expanded: open }} testID={`rec-${r.id}`}>
              {skin ? <Ionicons name={KIND_ICON[r.kind]} size={26} color={C.ink} /> : null}
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontWeight: skin ? '700' : '600' }]}>{r.title}</Text>
                <Sub>{r.priceFrom ? `${r.kind === 'stay' ? '1박' : '1인'} ${won(r.priceFrom)}부터` : KIND[r.kind]}</Sub>
              </View>
              <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={18} color={C.mute} />
            </Pressable>
            {open ? (
              <View style={{ paddingBottom: 12, gap: 8 }}>
                <Sub>
                  {r.reason}, {KIND[r.kind]}. {r.subtitle}
                </Sub>
                <Sub>광고주 {r.sponsor}. 실제 상품과 가격이 아니에요. 광고가 연결되면 예약은 상품 사이트에서 해요.</Sub>
                {canPlan ? <Button small kind="secondary" title="일정에 넣기" onPress={() => addToPlan(r)} testID={`rec-plan-${r.id}`} /> : null}
              </View>
            ) : null}
          </View>
        );
      })}
      {all ? <Sub style={{ paddingVertical: 8 }}>추천은 여행지만 보고 이 휴대폰에서 골라요. 결제 내역이나 동행자 정보는 광고에 쓰지 않아요.</Sub> : null}
      {recs.length > 2 ? (
        <Pressable onPress={() => setAll((v) => !v)} accessibilityRole="button" testID="recs-more" style={[{ minHeight: 48, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, divider]}>
          <Text style={[s.sub, { fontWeight: '600' }, skin && { color: C.accentInk, fontWeight: '700', fontSize: Math.round(15 * C.font) }]}>{all ? '접기' : `${recs.length - 2}개 더 보기`}</Text>
          {skin ? <Ionicons name={all ? 'chevron-up' : 'chevron-down'} size={18} color={C.accentInk} /> : null}
        </Pressable>
      ) : null}
    </Box>
  );
}

const KIND: Record<Recommendation['kind'], string> = { destination: '여행지', stay: '숙소', package: '패키지', activity: '체험' };
const KIND_ICON = { destination: 'airplane-outline', stay: 'bed-outline', package: 'briefcase-outline', activity: 'ticket-outline' } as const satisfies Record<Recommendation['kind'], string>;
