/** 예산 탭: 자유 사용 가능 예산, 예상 최종 비용, 오늘 예산, 카테고리별 */
import React from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { tripPhase } from '@travel-one/core';
import { useApp } from '../store';
import { won, timeLabel } from '../format';
import { Banner, Bar, Button, Card, H, Progress, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';

export function DashboardScreen() {
  const { forecast: f, ledger, offline, lastSyncedAt } = useApp();
  const nav = useNavigation<Nav>();
  const sm = f.summary;
  const today = ledger.today;
  const todayLimit = ledger.budget.daily[ledger.dayIso(today)] ?? ledger.budget.defaultDaily;
  const todaySpent = sm.byDay[today] ?? 0;
  const ph = tripPhase(ledger.trip, ledger.now());
  const when = ph.phase === 'before' ? `출발 D-${ph.daysUntil}` : ph.phase === 'after' ? '여행 끝' : `${today + 1}일차`;

  return (
    <Screen>
      <Card testID="free-card">
        <Sub>{ledger.trip.name} · {when}</Sub>
        <Text style={[s.sub, { marginTop: 10 }]}>자유 사용 가능 예산</Text>
        <Text style={[s.big, sm.freeToSpend < 0 && { color: C.spent }]} accessibilityLabel={`자유 사용 가능 예산 ${won(sm.freeToSpend)}`}>
          {won(sm.freeToSpend)}
        </Text>
        <View style={{ marginTop: 14 }}>
          <Bar
            parts={[
              { value: sm.actualSpent, color: C.spent },
              { value: sm.scheduled, color: C.scheduled },
              { value: sm.essentialUpcoming, color: C.essential },
              { value: sm.reserve, color: C.reserve },
              { value: Math.max(0, sm.freeToSpend), color: C.free },
            ]}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, gap: 12 }}>
          {[
            ['실제 지출', sm.actualSpent, C.spent],
            ['결제 예정', sm.scheduled, C.scheduled],
            ['남은 일정', sm.essentialUpcoming, C.essential],
            ['비상금', sm.reserve, C.reserve],
          ].map(([label, v, color]) => (
            <View key={label as string} style={{ minWidth: '40%' }}>
              <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color as string }} />
                <Sub>{label as string}</Sub>
              </Row>
              <Text style={[s.body, s.num]}>{won(v as number)}</Text>
            </View>
          ))}
        </View>
        {offline ? <Sub style={{ marginTop: 10 }}>오프라인 · 마지막 동기화 {timeLabel(lastSyncedAt, ledger.trip.utcOffsetMinutes)}</Sub> : null}
      </Card>

      {f.state === 'over' ? (
        <Banner text={`이대로면 예산을 ${won(-f.variance)} 넘어요`} action="일정 재설계" onPress={() => nav.navigate('Replan')} />
      ) : f.state === 'saving' ? (
        <Banner tone="ok" text={`예산이 ${won(f.variance)} 남을 것 같아요`} action="업그레이드 보기" onPress={() => nav.navigate('Replan')} />
      ) : null}
      {sm.needsReviewCount > 0 ? <Banner tone="review" text={`확인이 필요한 결제 ${sm.needsReviewCount}건`} action="확인하기" onPress={() => nav.navigate('Review')} /> : null}
      {sm.onHold > 0 ? <Banner tone="review" text={`보증금·임시 승인 ${won(sm.onHold)} 보류 중 (지출에 포함 안 함)`} /> : null}

      <Card>
        <H>예상 최종 비용</H>
        <Row>
          <Text style={[s.body, s.num, { fontSize: 22 }]}>{won(f.projectedTotal)}</Text>
          <Sub>한도 {won(f.limit)}</Sub>
        </Row>
        <Progress ratio={f.projectedTotal / f.limit} />
        <Sub style={{ marginTop: 6 }}>남은 날 하루 평균 {won(f.dailyDiscretionary)} 쓴다고 보고 계산했어요</Sub>
      </Card>

      <Card>
        <Row>
          <H>오늘 예산</H>
          <Sub>{won(todaySpent)} / {won(todayLimit)}</Sub>
        </Row>
        <Progress ratio={todaySpent / (todayLimit || 1)} />
        <Sub style={{ marginTop: 6 }}>오늘 남은 금액 {won(todayLimit - todaySpent)}</Sub>
      </Card>

      <Card>
        <Row>
          <H>카테고리별</H>
          <Button small kind="ghost" title="예산 설정" onPress={() => nav.navigate('Budget')} testID="money-budget-edit" />
        </Row>
        {Object.entries(ledger.budget.categories).map(([cat, lim]) => {
          const v = sm.byCategory[cat] ?? 0;
          return (
            <View key={cat} style={{ marginBottom: 10 }}>
              <Row>
                <Text style={s.body}>{cat}</Text>
                <Sub>
                  {won(v)} / {won(lim)} · {Math.round((v / (lim || 1)) * 100)}%
                </Sub>
              </Row>
              <Progress ratio={v / (lim || 1)} />
            </View>
          );
        })}
      </Card>

      {f.alerts.length ? (
        <Card>
          <H>알림</H>
          {f.alerts.map((a) => (
            <Text key={a} style={[s.body, { marginBottom: 4 }]}>
              • {a}
            </Text>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

