/**
 * 홈 탭 (아래 탭 맨 앞, 2026-12-17 Son 요청).
 * 첫 칸: 가장 가까운 여행 하나만 (여행지 · n박 n일 · D-day). 누르면 그 여행 화면으로.
 * 둘째 칸부터: 광고 칸 3개 (지금은 자리 표시용. 실제 광고·제휴 연결은 나중에).
 */
import React, { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { tripPhase } from '@travel-one/core';
import { useApp, type TripSummary } from '../store';
import { Button, Row, Screen, s } from '../ui/kit';
import { C } from '../ui/theme';

type Go = (name: string, params?: object) => void;

/** 끝나지 않은 여행 중 가장 가까운 것 (진짜 여행 먼저, 없으면 체험용). */
export function nearestTrip(trips: TripSummary[], now: string): TripSummary | undefined {
  const live = trips.filter((t) => t.sample || tripPhase(t, now).phase !== 'after');
  const sorted = [...live].sort((a, b) => Number(a.sample) - Number(b.sample) || a.startDate.localeCompare(b.startDate));
  return sorted[0];
}

const ADS = [
  { tone: 0, title: '광고 자리 1', text: '여행지 맞춤 제휴 상품이 들어갈 자리예요.' },
  { tone: 1, title: '광고 자리 2', text: '항공·숙소 특가 배너가 들어갈 자리예요.' },
  { tone: 2, title: '광고 자리 3', text: '여행자 보험·유심 같은 준비물 배너 자리예요.' },
];

export function StartScreen() {
  const { trips, ledgerOf, switchTrip, deleteTrip } = useApp();
  const [confirmDel, setConfirmDel] = useState(false);
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const now = new Date().toISOString();
  const t = nearestTrip(trips, now);
  const p = t ? tripPhase(t, now) : null;
  const cities = t ? [...new Set((ledgerOf(t.id)?.trip.stops ?? []).map((x) => x.city).filter(Boolean))].join(' · ') : '';
  const place = cities || t?.name || '';
  const dday = !t || !p ? '' : p.phase === 'after' ? '체험용' : p.phase === 'during' ? `${p.day + 1}일차` : p.daysUntil === 0 ? 'D-DAY' : `D-${p.daysUntil}`;

  return (
    <Screen>
      {t && p ? (
        <View>
        <Pressable
          testID="start-trip"
          accessibilityRole="button"
          accessibilityLabel={`${place} ${t.days - 1}박 ${t.days}일 ${dday}`}
          onPress={() => {
            switchTrip(t.id);
            go('Home');
          }}
          style={({ pressed }) => ({ backgroundColor: C.btn, borderRadius: Math.max(14, C.radius), padding: 22, flexDirection: 'row', alignItems: 'center', gap: 16, opacity: pressed ? 0.85 : 1 })}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.onBtn, opacity: 0.75, fontSize: 13, fontWeight: '700' }}>{t.sample ? '가장 가까운 여행 (예시)' : p.phase === 'during' ? '지금 여행 중' : '가장 가까운 여행'}</Text>
            <Text style={{ color: C.onBtn, fontSize: 24, fontWeight: '900', marginTop: 4 }} numberOfLines={2}>
              {place}
            </Text>
            <Text style={{ color: C.onBtn, fontSize: 16, fontWeight: '700', marginTop: 4 }}>
              {t.days - 1}박 {t.days}일
            </Text>
          </View>
          <Text testID="start-dday" style={{ color: C.onBtn, fontSize: 30, fontWeight: '900', marginTop: 22 }}>
            {dday}
          </Text>
        </Pressable>
        {/* 오른쪽 위: 바로 고치기(연필)·지우기(휴지통) (Son 2026-12-17) */}
        <View style={{ position: 'absolute', top: 10, right: 12, flexDirection: 'row', gap: 6 }}>
          <IconBtn icon="create-outline" label="여행 정보 고치기" testID="start-edit" onPress={() => (switchTrip(t.id), go('TripSetup', { edit: true }))} />
          <IconBtn icon="trash-outline" label="여행 지우기" testID="start-delete" onPress={() => setConfirmDel(true)} />
        </View>
        {confirmDel ? (
          <View testID="start-delete-confirm" style={{ marginTop: 10, padding: 14, borderRadius: Math.max(12, C.radius), borderWidth: 1.5, borderColor: C.spent, backgroundColor: C.card }}>
            <Text style={[s.body, { fontWeight: '800' }]}>'{place}' 여행을 지울까요?</Text>
            <Text style={{ color: C.mute, marginTop: 4 }}>일정·결제 기록이 모두 지워지고 되돌릴 수 없어요.</Text>
            <Row style={{ gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
              <Button small kind="secondary" title="취소" onPress={() => setConfirmDel(false)} testID="start-delete-cancel" />
              <Button small kind="danger" title="지우기" onPress={() => (deleteTrip(t.id), setConfirmDel(false))} testID="start-delete-ok" />
            </Row>
          </View>
        ) : null}
        </View>
      ) : (
        <Pressable
          testID="start-new-trip"
          accessibilityRole="button"
          onPress={() => go('TripSetup')}
          style={({ pressed }) => ({ backgroundColor: C.btn, borderRadius: Math.max(14, C.radius), padding: 22, opacity: pressed ? 0.85 : 1 })}
        >
          <Text style={{ color: C.onBtn, fontSize: 20, fontWeight: '900' }}>다가오는 여행이 없어요</Text>
          <Text style={{ color: C.onBtn, fontSize: 15, marginTop: 6 }}>눌러서 새 여행 만들기</Text>
        </Pressable>
      )}

      {ADS.map((a, i) => (
        <View
          key={i}
          testID={`start-ad-${i + 1}`}
          style={{ marginTop: 14, minHeight: 120, borderRadius: Math.max(12, C.radius), borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, backgroundColor: C.soft, padding: 18, justifyContent: 'center' }}
        >
          <Text style={{ alignSelf: 'flex-start', fontSize: 11, fontWeight: '800', color: C.mute, borderWidth: 1, borderColor: C.mute, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>AD</Text>
          <Text style={[s.body, { fontWeight: '800', fontSize: 17, marginTop: 8 }]}>{a.title}</Text>
          <Text style={{ color: C.mute, marginTop: 4 }}>{a.text}</Text>
        </View>
      ))}
    </Screen>
  );
}

function IconBtn({ icon, label, onPress, testID }: { icon: 'create-outline' | 'trash-outline'; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} testID={testID} style={({ pressed }) => ({ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? 'rgba(127,127,127,0.35)' : 'rgba(127,127,127,0.18)' })}>
      <Ionicons name={icon} size={18} color={C.onBtn} />
    </Pressable>
  );
}
