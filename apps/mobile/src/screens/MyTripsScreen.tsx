/**
 * 내 일정 관리: 다가오는 일정(D-day·전체 일정) | 지나간 추억(다녀온 여행 기록, 지우기만).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { estimateTravel, recordChanges, tripPhase, type RecordItem, type Travel } from '@travel-one/core';
import { useApp, type TripSummary } from '../store';
import { useMemories } from '../memories';
import { useRecaps } from '../recaps';
import { detailTargets } from '../tripStops';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { TransitSheet, type TransitRequest } from '../ui/TransitSheet';
import { priceText, won } from '../format';
import { Button, Card, Chip, H, Row, Screen, Sub, s, useScreenScroll } from '../ui/kit';
import { TripRouteMap, type StopSel, type TripPlace } from '../ui/TripRouteMap';
import { C } from '../ui/theme';
import { CoachSpot, useCoachVariant } from '../ui/Coach';
import { MediaTile } from '../ui/MediaGrid';
import { TripMenu } from '../ui/TripMenu';
import type { RootStack } from '../navigation';

type Go = (name: string, params?: object) => void;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const md = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
export const range = (start: string, days: number) => `${md(start)} ~ ${md(addDays(start, days - 1))} · ${days - 1}박 ${days}일`;

/**
 * 날짜별로 묶은 일정: 시간대마다 한 칸씩 카드. 누르면 그 자리에서 상세(메모·운영 시간·주소·메뉴·가는 방법)가 펼쳐지고,
 * map이 켜져 있으면 위 경로 지도에 그 장소와 앞 장소에서 오는 길을 강조한다. 지도 번호를 누르면 그 일정이 펼쳐진다.
 */
export function DayList({ items, startDate, days, mark, place, map }: { items: RecordItem[]; startDate: string; days: number; mark?: (i: RecordItem) => string | null; place?: TripPlace; map?: boolean }) {
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const [transit, setTransit] = useState<TransitRequest | null>(null);
  const [sel, setSel] = useState<StopSel>(null);
  const [mapDay, setMapDay] = useState(0);
  const scroller = useScreenScroll();
  const mapRef = useRef<View | null>(null);
  const cardRefs = useRef(new Map<string, View | null>());
  const scrollTo = (v: View | null | undefined) => setTimeout(() => scroller?.scrollIntoView(v, 8), 80);
  // 일정이 바뀌어 고른 칸이 없어지면 선택을 푼다
  useEffect(() => {
    if (sel && sel.k >= items.filter((x) => x.day === sel.day).length) setSel(null);
    if (mapDay >= days) setMapDay(0);
  }, [items, days]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (d: number, k: number, from: 'card' | 'map') => {
    const same = sel?.day === d && sel.k === k;
    if (same && from === 'card') return setSel(null);
    setSel({ day: d, k });
    setMapDay(d);
    // 카드를 누르면 위 지도로 올라가 강조를 보여 주고, 지도 번호를 누르면 그 일정으로 내려간다
    if (map && place) scrollTo(from === 'card' ? mapRef.current : cardRefs.current.get(`${d}-${k}`));
  };
  return (
    <View>
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
      <TransitSheet req={transit} onClose={() => setTransit(null)} />
      {map && place ? (
        <View ref={mapRef} collapsable={false} style={{ marginTop: 10 }}>
          <TripRouteMap items={items} days={days} place={place} day={mapDay} onDay={(d) => (setMapDay(d), setSel(null))} sel={sel} onPin={(d, k) => pick(d, k, 'map')} onDetail={() => sel && scrollTo(cardRefs.current.get(`${sel.day}-${sel.k}`))} testID="mytrip-map" />
        </View>
      ) : null}
      {Array.from({ length: days }, (_, d) => {
        const list = items.filter((i) => i.day === d);
        const targets = place ? detailTargets(items, d, place) : [];
        const pinNo = (k: number) => targets.slice(0, k + 1).filter((x) => !x.flight).length;
        return (
          <View key={d} style={{ marginTop: 12 }}>
            <View style={{ backgroundColor: C.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 }}>
              <Text style={[s.sub, { fontWeight: '700', color: C.ink }]}>
                {d + 1}일차 · {md(addDays(startDate, d))}
              </Text>
            </View>
            {list.length ? (
              list.map((i, k) => {
                const tag = mark?.(i);
                const t = targets[k];
                const prevName = k > 0 ? targets[k - 1]?.stop.name : undefined;
                const leg = t && !t.flight && (k > 0 || t.from.name !== t.hotel.name) && (t.from.lat !== t.stop.lat || t.from.lng !== t.stop.lng) ? (t.stop.travel ?? estimateTravel(t.from, t.stop, t.info ?? { transitFare: 2000 })) : undefined;
                const on = sel?.day === d && sel.k === k;
                const openTransit = () => t && leg && setTransit({ from: t.from, to: { lat: t.stop.lat, lng: t.stop.lng, name: t.stop.name, emoji: t.stop.emoji }, travel: leg, city: t.city, fare: t.info?.transitFare, label: t.label });
                return (
                  <View key={k}>
                    {leg && t ? (
                      <Pressable
                        onPress={openTransit}
                        accessibilityRole="button"
                        accessibilityLabel="이동 방법 자세히 보기"
                        testID={`leg-${d}-${k}`}
                        style={({ pressed }) => ({ marginLeft: 52, marginTop: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: on ? 2 : 1, borderStyle: on ? 'solid' : 'dashed', borderColor: on ? C.accent : C.line, backgroundColor: pressed ? C.tint : C.tint, flexDirection: 'row', alignItems: 'center', gap: 6 })}
                      >
                        <Text style={[s.sub, { flex: 1, color: C.ink }]}>
                          ┆ {t.from.name !== prevName ? `${t.from.name}에서 ` : ''}{C.icon === 'emoji' ? `${MODE_ICON[leg.mode]} ` : ''}{leg.mode} 약 {leg.minutes}분 · {leg.km}km
                        </Text>
                        <Text style={[s.sub, { color: C.accent, fontWeight: '700' }]}>{leg.mode === '대중교통' ? '타는 곳·요금 ›' : '길·대안 ›'}</Text>
                      </Pressable>
                    ) : null}
                    <View ref={(r) => void cardRefs.current.set(`${d}-${k}`, r)} collapsable={false} style={{ marginTop: 6, borderRadius: 12, borderWidth: on ? 2 : 1, borderColor: on ? C.accent : C.line, backgroundColor: C.soft2, overflow: 'hidden' }}>
                      <Pressable
                        onPress={() => pick(d, k, 'card')}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: on }}
                        testID={`plan-item-${d}-${k}`}
                        style={({ pressed }) => ({ flexDirection: 'row', gap: 10, padding: 10, alignItems: 'center', opacity: pressed ? 0.75 : 1 })}
                      >
                        <Text style={[s.body, s.num, { width: 52, fontWeight: '800', color: C.ink, textAlign: 'center' }]}>{i.time ?? '–'}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={[s.body, { fontWeight: '700' }]}>
                            {t && C.icon === 'emoji' ? `${t.stop.emoji} ` : ''}
                            {i.title}
                          </Text>
                          <Sub>
                            {i.category}
                            {i.place ? ` · ${i.place}` : ''}
                            {i.estimatedCost ? ` · ${won(i.estimatedCost)}` : ''}
                          </Sub>
                        </View>
                        {tag ? <Chip label={tag} tone="asset" /> : null}
                        {map && t && !t.flight ? (
                          <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? C.accent : C.accent, backgroundColor: on ? C.accent : C.card, alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ fontSize: 11, fontWeight: '900', color: on ? '#fff' : C.accent }}>{pinNo(k)}</Text>
                          </View>
                        ) : null}
                        <Text style={[s.sub, { alignSelf: 'center' }]}>{on ? '▲' : '▼'}</Text>
                      </Pressable>
                      {on ? <StopPanel i={i} t={t} leg={leg} onTransit={openTransit} onMore={t && !t.flight ? () => setDetail(t) : undefined} onMap={map && place && t && !t.flight ? () => scrollTo(mapRef.current) : undefined} /> : null}
                    </View>
                  </View>
                );
              })
            ) : (
              <Sub style={{ padding: 6 }}>일정 없음</Sub>
            )}
          </View>
        );
      })}
    </View>
  );
}

const MEAL: Record<string, string> = { lunch: '점심', dinner: '저녁', snack: '간식' };
const KIND: Record<string, string> = { sight: '명소', food: '맛집', cafe: '카페', market: '시장', shopping: '쇼핑', night: '야경·야시장', nature: '자연·공원', hotel: '숙소' };

/** 펼친 일정 칸: 예약(코스 고르기) 때 보던 정보를 그 자리에서. */
function StopPanel({ i, t, leg, onTransit, onMore, onMap }: { i: RecordItem; t?: ReturnType<typeof detailTargets>[number]; leg?: Travel; onTransit: () => void; onMore?: () => void; onMap?: () => void }) {
  const st = t?.stop;
  const line = (icon: string, text?: string) => (text ? <Sub style={{ marginTop: 3 }}>{C.icon === 'emoji' ? `${icon} ` : ''}{text}</Sub> : null);
  return (
    <View testID="plan-item-open" style={{ paddingHorizontal: 12, paddingBottom: 12, paddingTop: 2, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.card, gap: 2 }}>
      {t?.flight || !st ? (
        <>
          {line('🏷️', i.category)}
          {line('📍', i.place)}
          {line('💳', i.estimatedCost ? `예상 ${won(i.estimatedCost)}` : undefined)}
          {t?.flight ? <Sub style={{ marginTop: 6 }}>✈️ 항공 일정은 지도에 표시하지 않아요. 공항: {t.stop.address ?? '정보 없음'}</Sub> : null}
        </>
      ) : (
        <>
          <Text style={[s.sub, { marginTop: 8, color: C.ink, fontWeight: '700' }]}>
            {[t.label, st.meal ? MEAL[st.meal] : KIND[st.kind], st.start ? `${st.start}${st.end && st.end !== st.start ? `~${st.end}` : ''}` : ''].filter(Boolean).join(' · ')}
          </Text>
          {line('📝', [st.note, st.rating ? `★ ${st.rating}` : ''].filter(Boolean).join(' · ') || undefined)}
          {line('🕘', st.hours)}
          {line('📍', st.address ? `${st.address}${st.approximateAddress ? ' (대략적인 위치)' : ''}` : undefined)}
          {line('💳', priceText(st.cost, st.costUnknown))}
          {st.tip ? <Sub style={{ marginTop: 3, color: C.accent }}>💡 {st.tip}</Sub> : null}
          {st.menu?.length ? (
            <View style={{ marginTop: 6 }}>
              <Text style={[s.sub, { fontWeight: '700', color: C.ink }]}>대표 메뉴</Text>
              {st.menu.slice(0, 3).map((m) => (
                <Row key={m.name} style={{ paddingVertical: 2 }}>
                  <Sub style={{ flex: 1 }}>{m.name}</Sub>
                  <Sub>{m.price}</Sub>
                </Row>
              ))}
            </View>
          ) : null}
          <View style={{ marginTop: 6 }}>
            <Text style={[s.sub, { fontWeight: '700', color: C.ink }]}>가는 방법</Text>
            <Sub>
              {t.from.emoji ?? '📍'} {t.from.name} → {st.emoji} {st.name}
              {leg ? ` · ${MODE_ICON[leg.mode]} ${leg.mode} 약 ${leg.minutes}분 · ${leg.km}km${leg.cost ? ` · ${won(leg.cost)}` : ''}` : ' · 바로 옆이에요'}
            </Sub>
            {t.next ? <Sub>다음: {t.next.emoji ?? ''} {t.next.name}</Sub> : null}
          </View>
          <Row style={{ gap: 8, marginTop: 8 }}>
            {onMap ? (
              <View style={{ flex: 1 }}>
                <Button small kind="secondary" title="🗺️ 지도에서 보기" onPress={onMap} testID="plan-item-map" />
              </View>
            ) : null}
            {leg ? (
              <View style={{ flex: 1 }}>
                <Button small kind="secondary" title="🚇 타는 곳·요금" onPress={onTransit} testID="plan-item-transit" />
              </View>
            ) : null}
          </Row>
          {onMore ? (
            <View style={{ marginTop: 6 }}>
              <Button small kind="ghost" title="사진·연락처·메뉴 전체 보기 ›" onPress={onMore} testID="plan-item-more" />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const MODE_ICON: Record<string, string> = { 도보: '🚶', 대중교통: '🚇', 택시: '🚕' };

function UpcomingCard({ t, now }: { t: TripSummary; now: string }) {
  const { ledgerOf, switchTrip } = useApp();
  const { placesOf } = useMemories();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const [open, setOpen] = useState(false);
  const l = ledgerOf(t.id);
  const p = tripPhase(t, now);
  const items = l?.timeline() ?? [];
  const city = (l?.trip.stops ?? []).map((x) => x.city).join(' → ');
  const big = t.sample ? '체험용' : p.phase === 'during' ? `${p.day + 1}일차` : p.daysUntil === 0 ? 'D-DAY' : `D-${p.daysUntil}`;
  return (
    <Card testID={`upcoming-${t.id}`}>
      {/* 위쪽 머리만 눌러 접고 편다 (안의 일정 칸을 눌러도 접히지 않게) */}
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} testID={`upcoming-toggle-${t.id}`} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Row style={{ alignItems: 'center', gap: 12 }}>
        <View style={{ minWidth: 72, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, backgroundColor: p.phase === 'during' ? C.accent : C.sel, alignItems: 'center' }}>
          <Text style={{ color: p.phase === 'during' ? C.onAccent : C.onSel, fontWeight: '900', fontSize: 18 }}>{big}</Text>
          {p.phase === 'during' ? <Text style={{ color: '#fff', fontSize: 11 }}>여행 중</Text> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[s.body, { fontWeight: '800', fontSize: 17 }]}>{t.name}</Text>
          <Sub>{range(t.startDate, t.days)}</Sub>
          <Sub>
            {city || '도시 미정'} · 일정 {items.length}개
          </Sub>
        </View>
        <View style={{ alignItems: 'flex-end', alignSelf: 'stretch', justifyContent: 'space-between' }}>
          <TripMenu tripId={t.id} tripName={t.name} testID={`upcoming-more-${t.id}`} />
          <Text style={{ color: C.mute }}>{open ? '접기' : '전체 일정'}</Text>
        </View>
      </Row>
      </Pressable>
      {open ? (
        <View>
          <Sub style={{ marginTop: 8 }}>일정을 누르면 자세한 정보가 펼쳐지고, 지도에 그 장소와 가는 길이 빨갛게 표시돼요.</Sub>
          <DayList map items={items} startDate={t.startDate} days={t.days} place={{ country: l?.trip.stops?.[0]?.country, city: l?.trip.stops?.[0]?.city, snap: placesOf(t.id) }} />
          <Row style={{ gap: 8, marginTop: 12 }}>
            <View style={{ flex: 1 }}>
              <Button small kind="secondary" title="일정 고치기" onPress={() => (switchTrip(t.id), go('Tabs', { screen: 'Plan' }))} testID={`upcoming-edit-${t.id}`} />
            </View>
            <View style={{ flex: 1 }}>
              <Button small kind="secondary" title="예산·결제 보기" onPress={() => (switchTrip(t.id), go('TripHome'))} testID={`upcoming-home-${t.id}`} />
            </View>
          </Row>
        </View>
      ) : null}
    </Card>
  );
}

export function MyTripsScreen() {
  const { trips } = useApp();
  const { records, memoriesOf, prefs, addSampleRecord, uriOf } = useMemories();
  const { recapOf } = useRecaps();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const route = useRoute<RouteProp<RootStack, 'MyTrips'>>();
  const [seg, setSeg] = useState<'upcoming' | 'past'>(route.params?.seg ?? 'upcoming');
  useCoachVariant(seg === 'past' ? 'past' : null);
  const now = new Date().toISOString();
  const upcoming = trips.filter((t) => t.sample || tripPhase(t, now).phase !== 'after').sort((a, b) => Number(a.sample) - Number(b.sample) || a.startDate.localeCompare(b.startDate));

  return (
    <Screen>
      <CoachSpot id="segments">
        <View style={{ flexDirection: 'row', backgroundColor: C.soft, borderRadius: 12, padding: 4 }}>
          {(
            [
              ['upcoming', `다가오는 일정 ${upcoming.length}`],
              ['past', `지나간 추억 ${records.length}`],
            ] as const
          ).map(([k, label]) => (
            <Pressable key={k} onPress={() => setSeg(k)} accessibilityRole="tab" accessibilityState={{ selected: seg === k }} testID={`seg-${k}`} style={{ flex: 1, paddingVertical: 10, borderRadius: 9, backgroundColor: seg === k ? C.card : 'transparent', alignItems: 'center' }}>
              <Text style={{ fontWeight: seg === k ? '800' : '600', color: seg === k ? C.ink : C.mute }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </CoachSpot>

      {seg === 'upcoming' ? (
        <CoachSpot id="list" style={{ gap: 12 }}>
          {upcoming.length ? (
            upcoming.map((t) => <UpcomingCard key={t.id} t={t} now={now} />)
          ) : (
            <Card>
              <H>다가오는 여행이 없어요</H>
              <Sub>여행 계획하기로 항공·호텔·코스를 받아 첫 여행을 만들어 보세요.</Sub>
              <View style={{ marginTop: 10 }}>
                <Button title="✈️ 여행 계획하기" onPress={() => go('AutoPlan', {})} testID="mytrips-plan" />
              </View>
            </Card>
          )}
        </CoachSpot>
      ) : (
        <>
          <CoachSpot id="learn">
            <Card style={{ backgroundColor: C.tint }} testID="learn-card">
              <Text style={[s.body, { fontWeight: '800' }]}>🧠 다음 여행 계획에 반영해요</Text>
              {prefs ? (
                <Sub style={{ marginTop: 4 }}>
                  지난 여행 {prefs.trips}번 · 하루 평균 {prefs.stopsPerDay}곳 · 먹거리 {Math.round(prefs.foodShare * 100)}%
                  {prefs.avoid.length ? ` · 뺀 곳 ${prefs.avoid.length}곳은 다시 넣지 않아요` : ''} → 다음엔 '{{ classic: '명소 위주', food: '먹거리 위주', relaxed: '여유롭게' }[prefs.theme]}' 코스를 먼저 보여 드려요.
                </Sub>
              ) : (
                <Sub style={{ marginTop: 4 }}>다녀온 여행 일정(직접 고친 것까지)을 기록해 두고, 다음에 여행 계획하기가 코스를 짤 때 참고해요.</Sub>
              )}
              <Sub style={{ marginTop: 4 }}>지나간 여행 기록은 고칠 수 없고 지우기만 할 수 있어요.</Sub>
            </Card>
          </CoachSpot>
          <CoachSpot id="list" style={{ gap: 12 }}>
            {records.map((r) => {
              const mems = memoriesOf(r.tripId);
              const media = mems.flatMap((m) => m.media);
              const ch = recordChanges(r);
              return (
                <Card key={r.tripId} onPress={() => go('PastTrip', { id: r.tripId })} testID={`past-${r.tripId}`}>
                  <Row style={{ gap: 12, alignItems: 'center' }}>
                    {media[0] ? (
                      <MediaTile item={{ media: media[0], uri: uriOf(media[0]) }} size={64} onPress={() => go('PastTrip', { id: r.tripId })} />
                    ) : (
                      <View style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ fontSize: 26 }}>🧳</Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={[s.body, { fontWeight: '800' }]}>{r.name}</Text>
                      <Sub>{range(r.startDate, r.days)}</Sub>
                      <Sub>
                        일정 {r.final.length}개{ch.added.length || ch.removed.length ? ` · 직접 바꾼 곳 ${ch.added.length + ch.removed.length}` : ''} · 추억 {mems.length}개
                      </Sub>
                    </View>
                    {r.sample ? <Chip label="체험용" /> : recapOf(r.tripId)?.completed ? <Chip label="돌아봄" tone="ok" /> : <Chip label="돌아보기" tone="asset" />}
                    <Text style={{ color: C.mute }}>›</Text>
                  </Row>
                </Card>
              );
            })}
            {!records.length ? (
              <Card>
                <H>아직 다녀온 여행이 없어요</H>
                <Sub>여행 날짜가 지나면 그때 일정이 여기 기록으로 남아요. 어떻게 보이는지 먼저 보려면 체험용 기록을 넣어 보세요.</Sub>
                <View style={{ marginTop: 10 }}>
                  <Button kind="secondary" title="체험용 지난 여행 기록 넣기" onPress={addSampleRecord} testID="past-sample" />
                </View>
              </Card>
            ) : null}
          </CoachSpot>
        </>
      )}
    </Screen>
  );
}
