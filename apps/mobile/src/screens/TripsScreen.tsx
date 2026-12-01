/** 내 여행: 여행 바꾸기·만들기·지우기, 그리고 여행이 없을 때 첫 화면 */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { tripPhase } from '@travel-one/core';
import { useApp, type TripSummary } from '../store';
import { Button, Card, Chip, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';
import { JoinCard } from './ShareCard';

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

function phaseLabel(t: TripSummary, now: string): { label: string; tone: 'ok' | 'review' | 'muted' | 'default' } {
  if (t.sample) return { label: '체험용', tone: 'default' };
  const p = tripPhase(t, now);
  if (p.phase === 'before') return { label: `D-${p.daysUntil}`, tone: 'review' };
  if (p.phase === 'during') return { label: `여행 중 ${p.day + 1}일차`, tone: 'ok' };
  return { label: '다녀옴', tone: 'muted' };
}

export function TripsScreen() {
  const { trips, activeTripId, switchTrip, deleteTrip, addSampleTrip } = useApp();
  const nav = useNavigation<Nav>();
  const [confirm, setConfirm] = useState<string | null>(null);
  const now = new Date().toISOString();
  const hasSample = trips.some((t) => t.sample);
  const goHome = () => (nav.navigate as unknown as (name: string, params: object) => void)('Tabs', { screen: 'Home' });

  return (
    <Screen>
      <Button title="✨ 앱이 여행 짜 주기" onPress={() => nav.navigate('AutoPlan', {})} testID="trips-auto" />
      <Sub style={{ marginTop: 6 }}>예산·날짜·도시·인원만 넣으면 항공편 → 호텔 → 코스를 찾아 드려요.</Sub>
      <View style={{ height: 8 }} />
      <Button kind="secondary" title="직접 만들기" onPress={() => nav.navigate('TripSetup', {})} testID="trips-new" />
      <View style={{ height: 12 }} />
      {trips.map((t) => {
        const ph = phaseLabel(t, now);
        const active = t.id === activeTripId;
        return (
          <Card
            key={t.id}
            testID={`trip-${t.id}`}
            onPress={() => {
              switchTrip(t.id);
              goHome();
            }}
            style={active ? { borderWidth: 2, borderColor: C.ink } : undefined}
          >
            <Row>
              <Text style={[s.body, { fontWeight: '800', flex: 1 }]}>{t.name}</Text>
              {t.shared ? <Chip label="공유 중" tone="asset" /> : null}
              <Chip label={ph.label} tone={ph.tone} />
            </Row>
            <Sub>
              {md(t.startDate)} ~ {md(addDays(t.startDate, t.days - 1))} · {t.days}일{active ? ' · 지금 보는 여행' : ''}
            </Sub>
            <Row style={{ justifyContent: 'flex-end', marginTop: 6 }}>
              {confirm === t.id ? (
                <Row style={{ gap: 8 }}>
                  <Sub style={{ color: C.spent }}>결제 기록까지 이 기기에서 지워져요</Sub>
                  <Button small kind="danger" title="지우기" onPress={() => (deleteTrip(t.id), setConfirm(null))} testID={`trip-delete-${t.id}`} />
                  <Button small kind="ghost" title="취소" onPress={() => setConfirm(null)} />
                </Row>
              ) : (
                <Button small kind="ghost" title="지우기" onPress={() => setConfirm(t.id)} />
              )}
            </Row>
          </Card>
        );
      })}
      <JoinCard />
      {!hasSample ? <Button
          kind="ghost"
          title="체험용 도쿄 여행 추가"
          onPress={() => {
            addSampleTrip();
            goHome();
          }}
        /> : null}
    </Screen>
  );
}

/** 여행이 하나도 없을 때 */
export function WelcomeScreen() {
  // 동행자에게 초대 코드를 받았으면 바로 참여
  const { addSampleTrip } = useApp();
  const nav = useNavigation<Nav>();
  return (
    <Screen>
      <Card>
        <Text style={[s.big, { fontSize: 28 }]}>Travel One</Text>
        <Sub style={{ marginTop: 8 }}>여행 경비를 카드 알림·명세서·예약 메일로 모아 남은 예산과 마지막 날까지 쓸 돈을 보여 줘요. 동행자와 나눌 돈도 계산해요.</Sub>
      </Card>
      <Card>
        <H>첫 여행 만들기</H>
        <Sub>예산, 날짜, 나라·도시, 인원만 넣으면 항공편부터 호텔, 맛집이 들어간 코스까지 앱이 찾아 드려요. 보고 고르기만 하면 돼요.</Sub>
        <View style={{ marginTop: 12, gap: 8 }}>
          <Button title="✨ 앱이 여행 짜 주기" onPress={() => nav.navigate('AutoPlan', {})} testID="welcome-auto" />
          <Button kind="secondary" title="직접 만들기" onPress={() => nav.navigate('TripSetup', {})} testID="welcome-new" />
        </View>
      </Card>
      <Card>
        <H>먼저 둘러보기</H>
        <Sub>결제가 몇 건 들어 있는 도쿄 4박 5일 예시 여행으로 화면을 살펴볼 수 있어요.</Sub>
        <View style={{ marginTop: 12 }}>
          <Button kind="secondary" title="예시 여행 열기" onPress={addSampleTrip} testID="welcome-sample" />
        </View>
      </Card>
      <JoinCard />
    </Screen>
  );
}
