/**
 * 내 일정 관리: 다가오는 일정(D-day·전체 일정) | 지나간 추억(다녀온 여행 기록, 지우기만).
 */
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { estimateTravel, recordChanges, tripPhase, type RecordItem } from '@travel-one/core';
import { useApp, type TripSummary } from '../store';
import { useMemories, type TripPlaces } from '../memories';
import { useRecaps } from '../recaps';
import { detailTargets } from '../tripStops';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { TransitSheet, type TransitRequest } from '../ui/TransitSheet';
import { won } from '../format';
import { Button, Card, Chip, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { CoachSpot, useCoachVariant } from '../ui/Coach';
import { MediaTile } from '../ui/MediaGrid';
import { TripMenu } from '../ui/TripMenu';
import type { RootStack } from '../navigation';

type Go = (name: string, params?: object) => void;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const md = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
export const range = (start: string, days: number) => `${md(start)} ~ ${md(addDays(start, days - 1))} · ${days - 1}박 ${days}일`;

/** 날짜별로 묶은 일정: 시간대마다 한 칸씩 카드. 누르면 상세(사진·주소·연락처·메뉴·지도·가는 방법). */
export function DayList({ items, startDate, days, mark, place }: { items: RecordItem[]; startDate: string; days: number; mark?: (i: RecordItem) => string | null; place?: { country?: string; city?: string; snap?: TripPlaces } }) {
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const [transit, setTransit] = useState<TransitRequest | null>(null);
  return (
    <View>
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
      <TransitSheet req={transit} onClose={() => setTransit(null)} />
      {Array.from({ length: days }, (_, d) => {
        const list = items.filter((i) => i.day === d);
        const targets = place ? detailTargets(items, d, place) : [];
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
                return (
                  <View key={k}>
                    {leg && t ? (
                      <Pressable
                        onPress={() => setTransit({ from: t.from, to: { lat: t.stop.lat, lng: t.stop.lng, name: t.stop.name, emoji: t.stop.emoji }, travel: leg, city: t.city, fare: t.info?.transitFare, label: t.label })}
                        accessibilityRole="button"
                        accessibilityLabel="이동 방법 자세히 보기"
                        testID={`leg-${d}-${k}`}
                        style={({ pressed }) => ({ marginLeft: 52, marginTop: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, backgroundColor: pressed ? C.tint : C.tint, flexDirection: 'row', alignItems: 'center', gap: 6 })}
                      >
                        <Text style={[s.sub, { flex: 1, color: C.ink }]}>
                          ┆ {t.from.name !== prevName ? `${t.from.emoji ?? '📍'} ${t.from.name}에서 ` : ''}{MODE_ICON[leg.mode]} {leg.mode} 약 {leg.minutes}분 · {leg.km}km
                        </Text>
                        <Text style={[s.sub, { color: C.accent, fontWeight: '700' }]}>{leg.mode === '대중교통' ? '타는 곳·요금 ›' : '길·대안 ›'}</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      disabled={!t || t.flight}
                      onPress={() => t && !t.flight && setDetail(t)}
                      accessibilityRole="button"
                      testID={`plan-item-${d}-${k}`}
                      style={({ pressed }) => ({ flexDirection: 'row', gap: 10, marginTop: 6, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: pressed ? C.soft2 : C.soft2, alignItems: 'center' })}
                    >
                      <Text style={[s.body, s.num, { width: 52, fontWeight: '800', color: C.ink, textAlign: 'center' }]}>{i.time ?? '–'}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.body, { fontWeight: '700' }]}>
                          {t ? `${t.stop.emoji} ` : ''}
                          {i.title}
                        </Text>
                        <Sub>
                          {i.category}
                          {i.place ? ` · ${i.place}` : ''}
                          {i.estimatedCost ? ` · ${won(i.estimatedCost)}` : ''}
                        </Sub>
                      </View>
                      {tag ? <Chip label={tag} tone="asset" /> : null}
                      {t && !t.flight ? <Text style={[s.sub, { alignSelf: 'center' }]}>›</Text> : null}
                    </Pressable>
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
    <Card testID={`upcoming-${t.id}`} onPress={() => setOpen((v) => !v)}>
      <Row style={{ alignItems: 'center', gap: 12 }}>
        <View style={{ minWidth: 72, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, backgroundColor: p.phase === 'during' ? C.free : C.btn, alignItems: 'center' }}>
          <Text style={{ color: p.phase === 'during' ? '#fff' : C.onBtn, fontWeight: '900', fontSize: 18 }}>{big}</Text>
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
      {open ? (
        <View>
          <Sub style={{ marginTop: 8 }}>일정을 누르면 사진·주소·연락처·메뉴·지도와 앞 일정에서 가는 방법이 자세히 나와요.</Sub>
          <DayList items={items} startDate={t.startDate} days={t.days} place={{ country: l?.trip.stops?.[0]?.country, city: l?.trip.stops?.[0]?.city, snap: placesOf(t.id) }} />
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
