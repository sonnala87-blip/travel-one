/**
 * 홈: 지금 여행 한눈에, 앱 사용법 안내·소개, 여행지·숙박·패키지 추천 (광고 자리).
 * 예산은 '예산' 탭, 날짜·시간 순 일정은 '일정' 탭에 있다.
 */
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { recommend, stopForDay, tripPhase, type Recommendation } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { itineraryMeta } from './ItineraryScreen';

type Go = (name: string, params?: object) => void;

const TIPS: Array<{ emoji: string; title: string; text: string; to: string }> = [
  { emoji: '🔔', title: '결제는 자동으로', text: '카드 결제 알림·명세서·예약 메일을 모아 지출을 채워요.', to: 'CardAlerts' },
  { emoji: '🗺️', title: '모자라면 재설계', text: '예산이 넘칠 것 같으면 대체안으로 일정을 다시 짜 줘요.', to: 'Replan' },
  { emoji: '👥', title: '같이 쓰고 나누기', text: '동행자를 초대하면 누가 얼마 보낼지 바로 계산돼요.', to: 'Settlement' },
  { emoji: '🧾', title: '영수증은 사진으로', text: '사진은 이 휴대폰에만 두고 금액만 기록해요.', to: 'Add' },
];

export function HomeScreen() {
  const { ledger: l, forecast: f, refresh, showToast, activeTripId, deleteTrip } = useApp();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const [guideOpen, setGuideOpen] = useState(true);
  const [openOffer, setOpenOffer] = useState<string | null>(null);
  /** 여행 카드 더보기(⋯): 'menu' 수정·삭제 메뉴, 'delete' 삭제 확인 */
  const [tripMenu, setTripMenu] = useState<null | 'menu' | 'delete'>(null);

  const ph = tripPhase(l.trip, l.now());
  const when = ph.phase === 'before' ? `출발 D-${ph.daysUntil}` : ph.phase === 'after' ? '여행 끝' : `${l.today + 1}일차`;
  const fromDay = ph.phase === 'during' ? l.today : 0;
  const next = l.timeline().find((i) => i.day >= fromDay && !i.isPaid);
  const city = stopForDay(l.trip, fromDay)?.city;

  const steps = [
    { done: true, title: '여행 만들기', text: '나라·도시, 날짜, 동행자', to: 'TripSetup', params: { edit: true } },
    { done: l.itinerary.some((i) => i.time || i.estimatedCost > 0), title: '도시별 일정 짜기', text: '날짜·시간마다 어디를 어떻게 가고 얼마 쓰는지', to: 'Plan' },
    { done: l.budget.total > 0, title: '예산 정하기', text: '개인 예산 또는 일행 전체 예산', to: 'Budget' },
    { done: l.list({}).length > 0, title: '결제 모으기', text: '카드 알림·명세서·예약 메일·영수증·직접 입력', to: 'Add' },
    { done: l.trip.members.length > 1, title: '동행자와 정산하기', text: '초대 코드로 함께 기록하고 나누기', to: 'Settlement' },
  ];
  const doneCount = steps.filter((x) => x.done).length;

  const recs = useMemo(() => recommend(l.trip, { limit: 6 }), [l.trip]);

  const addToPlan = (r: Recommendation) => {
    const stop = (l.trip.stops ?? []).find((x) => x.city === r.city) ?? (l.trip.stops ?? []).find((x) => x.country === r.country);
    const day = stop ? stop.startDay + (r.kind === 'activity' && stop.nights > 0 ? 1 : 0) : fromDay;
    const cost = (r.priceFrom ?? 0) * (r.kind === 'stay' ? Math.max(1, stop?.nights ?? r.nights ?? 1) : 1);
    l.addItineraryItem({ day: Math.min(day, l.trip.days - 1), title: r.title, category: r.category, estimatedCost: cost, place: r.city, essential: false });
    refresh();
    showToast({ text: `${Math.min(day, l.trip.days - 1) + 1}일차 일정에 넣었어요 (예상 ${won(cost)})` });
  };

  return (
    <Screen>
      <Card testID="home-trip" style={{ zIndex: 2 }}>
        <Row style={{ alignItems: 'flex-start' }}>
          <Sub style={{ flex: 1 }}>
            {when}
            {city ? ` · ${city}` : ''}
          </Sub>
          <Pressable
            onPress={() => setTripMenu((v) => (v ? null : 'menu'))}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="여행 더보기"
            testID="home-trip-more"
            style={({ pressed }) => ({ paddingHorizontal: 8, paddingVertical: 2, marginRight: -6, marginTop: -4, borderRadius: 8, opacity: pressed ? 0.6 : 1 })}
          >
            <Text style={{ fontSize: 20, fontWeight: '800', color: C.mute, letterSpacing: 1 }}>⋯</Text>
          </Pressable>
        </Row>
        {tripMenu === 'menu' ? (
          <View
            testID="home-trip-menu"
            style={{ position: 'absolute', top: 40, right: 12, zIndex: 10, elevation: 6, minWidth: 140, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: C.line, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, overflow: 'hidden' }}
          >
            <Pressable
              onPress={() => {
                setTripMenu(null);
                go('TripSetup', { edit: true });
              }}
              accessibilityRole="button"
              testID="home-trip-edit"
              style={({ pressed }) => ({ paddingVertical: 12, paddingHorizontal: 14, backgroundColor: pressed ? '#f4f5f7' : '#fff' })}
            >
              <Text style={[s.body, { fontWeight: '600' }]}>✏️ 수정</Text>
            </Pressable>
            <View style={{ height: 1, backgroundColor: '#eef1f5' }} />
            <Pressable
              onPress={() => setTripMenu('delete')}
              accessibilityRole="button"
              testID="home-trip-delete"
              style={({ pressed }) => ({ paddingVertical: 12, paddingHorizontal: 14, backgroundColor: pressed ? '#f4f5f7' : '#fff' })}
            >
              <Text style={[s.body, { fontWeight: '600', color: C.spent }]}>🗑️ 삭제</Text>
            </Pressable>
          </View>
        ) : null}
        <Text style={[s.body, { fontWeight: '800', fontSize: 20, marginTop: 2 }]}>{l.trip.name}</Text>
        <Row style={{ marginTop: 10 }}>
          <Sub>자유 사용 가능 예산</Sub>
          <Text style={[s.body, s.num, f.summary.freeToSpend < 0 && { color: C.spent }]}>{won(f.summary.freeToSpend)}</Text>
        </Row>
        {next ? (
          <View style={{ marginTop: 8, padding: 10, borderRadius: 8, backgroundColor: '#f4f5f7' }}>
            <Sub>다음 일정 · {next.day + 1}일차{next.time ? ` ${next.time}` : ''}</Sub>
            <Text style={[s.body, { fontWeight: '700' }]}>{next.title}</Text>
            <Sub>{itineraryMeta(next)}</Sub>
          </View>
        ) : null}
        <Row style={{ gap: 8, marginTop: 10 }}>
          <View style={{ flex: 1 }}>
            <Button small kind="secondary" title="📅 일정 보기" onPress={() => go('Plan')} testID="home-go-plan" />
          </View>
          <View style={{ flex: 1 }}>
            <Button small kind="secondary" title="💰 예산 보기" onPress={() => go('Money')} testID="home-go-money" />
          </View>
        </Row>
        {tripMenu === 'delete' ? (
          <View testID="home-trip-delete-confirm" style={{ marginTop: 10, padding: 12, borderRadius: 8, backgroundColor: '#fdf0f0', gap: 8 }}>
            <Text style={[s.body, { fontWeight: '700' }]}>'{l.trip.name}' 여행을 지울까요?</Text>
            <Sub>일정·예산·결제 기록까지 이 기기에서 지워지고 되돌릴 수 없어요.</Sub>
            <Row style={{ gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button small kind="ghost" title="취소" onPress={() => setTripMenu(null)} testID="home-trip-delete-cancel" />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  small
                  kind="danger"
                  title="삭제"
                  onPress={() => {
                    setTripMenu(null);
                    if (activeTripId) deleteTrip(activeTripId);
                  }}
                  testID="home-trip-delete-ok"
                />
              </View>
            </Row>
          </View>
        ) : null}
      </Card>

      <Card testID="home-guide">
        <Row>
          <H>Travel One 이렇게 써요</H>
          <Pressable onPress={() => setGuideOpen((v) => !v)} hitSlop={8} accessibilityRole="button" testID="home-guide-toggle">
            <Sub>
              {doneCount}/{steps.length} {guideOpen ? '접기' : '펼치기'}
            </Sub>
          </Pressable>
        </Row>
        {guideOpen
          ? steps.map((x, i) => (
              <Pressable key={x.title} onPress={() => go(x.to, x.params)} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, alignItems: 'center' }} accessibilityRole="button" testID={`home-step-${i}`}>
                <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: x.done ? C.free : '#eef1f5' }}>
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
          <Pressable key={t.title} onPress={() => go(t.to)} style={[s.card, { width: 220, padding: 14 }]} accessibilityRole="button">
            <Text style={{ fontSize: 24 }}>{t.emoji}</Text>
            <Text style={[s.body, { fontWeight: '800', marginTop: 4 }]}>{t.title}</Text>
            <Sub>{t.text}</Sub>
          </Pressable>
        ))}
      </ScrollView>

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
            <Pressable key={r.id} onPress={() => setOpenOffer(open ? null : r.id)} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#eef1f5', marginTop: 8 }} accessibilityRole="button" testID={`rec-${r.id}`}>
              <View style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: '#f4f5f7', alignItems: 'center', justifyContent: 'center' }}>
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
    </Screen>
  );
}

const KIND: Record<Recommendation['kind'], string> = { destination: '여행지', stay: '숙소', package: '패키지', activity: '체험' };
