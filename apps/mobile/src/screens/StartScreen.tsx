/**
 * 홈 탭 (아래 탭 맨 앞, 2026-12-17 Son 요청).
 * 가장 가까운 여행 하나 → 추천 여행·숙소 2개(+ 더 보기) → 사용법(접음) → 광고 작은 한 칸 (시안 A, Son 2026-12-29).
 * 광고 칸은 세모귀·한달살림을 하루씩 번갈아 보여 주고, 누르면 그 자리에서 홍보 영상이 펼쳐진다 (소리는 끈 채).
 */
import React, { useEffect, useState } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { tripPhase } from '@travel-one/core';
import { useApp, type TripSummary } from '../store';
import { Button, Card, Row, Screen, Sub, s } from '../ui/kit';
import { ActionMenu, DotsButton } from '../ui/ActionMenu';
import { TripHero } from '../ui/skin';
import { C } from '../ui/theme';
import { GuideWidget, RecsWidget, useHomeCtx } from './HomeScreen';

type Go = (name: string, params?: object) => void;

/** 끝나지 않은 여행 중 가장 가까운 것 (진짜 여행 먼저, 없으면 체험용). */
export function nearestTrip(trips: TripSummary[], now: string): TripSummary | undefined {
  const live = trips.filter((t) => t.sample || tripPhase(t, now).phase !== 'after');
  const sorted = [...live].sort((a, b) => Number(a.sample) - Number(b.sample) || a.startDate.localeCompare(b.startDate));
  return sorted[0];
}

const VIDEO_ADS = [
  { id: 'semogwi', src: require('../../assets/ads/semogwi.mp4'), thumb: require('../../assets/ads/semogwi.jpg'), title: '세모귀', text: '동물 친구들과 떠나는 모험 RPG', ratio: 9 / 16 },
  { id: 'hanmonth', src: require('../../assets/ads/hanmonth.mp4'), thumb: require('../../assets/ads/hanmonth.jpg'), title: '한달살림 (개발 중)', text: '이번 달 얼마 더 써도 되는지 보는 가계부', ratio: 16 / 9 },
];

/** 광고 한 칸. 날마다 번갈아 나온다. */
function SmallAd() {
  const ad = VIDEO_ADS[Math.floor(Date.now() / 86_400_000) % VIDEO_ADS.length];
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ padding: 14 }} testID="start-ad-1">
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`광고, ${ad.title}. 누르면 홍보 영상 ${open ? '접기' : '보기'}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Image source={ad.thumb} style={{ width: 72, height: 72, borderRadius: 14, backgroundColor: C.soft }} resizeMode="cover" />
        <View style={{ flex: 1 }}>
          <Sub>광고</Sub>
          <Text style={[s.body, { fontWeight: '700' }]}>{ad.title}</Text>
          <Sub>{ad.text}</Sub>
        </View>
      </Pressable>
      {open ? <VideoAd ad={ad} n={1} /> : null}
    </Card>
  );
}

function VideoAd({ ad, n }: { ad: (typeof VIDEO_ADS)[number]; n: number }) {
  const [muted, setMuted] = useState(true);
  const player = useVideoPlayer(ad.src, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  // 웹은 화면에 붙은 뒤에 재생을 다시 걸어야 자동 재생된다
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => status === 'readyToPlay' && player.play());
    const t = setTimeout(() => player.play(), 300);
    return () => {
      sub.remove();
      clearTimeout(t);
    };
  }, [player]);
  const vertical = ad.ratio < 1;
  return (
    <View testID={`start-ad-video-${n}`} style={{ marginTop: 14, borderRadius: Math.max(12, C.radius), overflow: 'hidden', backgroundColor: '#111' }}>
      <Pressable
        onPress={() => {
          player.muted = !muted;
          setMuted(!muted);
          player.play();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${ad.title} 홍보 영상, 누르면 소리 ${muted ? '켜기' : '끄기'}`}
        style={{ width: '100%', aspectRatio: vertical ? 4 / 5 : ad.ratio }}
      >
        <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit={vertical ? 'contain' : 'cover'} nativeControls={false} pointerEvents="none" />
        <View style={{ position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 }}>
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>AD</Text>
        </View>
        <View style={{ position: 'absolute', bottom: 10, right: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={18} color="#fff" />
        </View>
      </Pressable>
    </View>
  );
}

export function StartScreen() {
  const { trips, ledgerOf, switchTrip, deleteTrip } = useApp();
  const [confirmDel, setConfirmDel] = useState(false);
  const ctx = useHomeCtx();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const now = new Date().toISOString();
  const t = nearestTrip(trips, now);
  const p = t ? tripPhase(t, now) : null;
  const cities = t ? [...new Set((ledgerOf(t.id)?.trip.stops ?? []).map((x) => x.city).filter(Boolean))].join(' · ') : '';
  const place = cities || t?.name || '';
  const label = !t || !p ? '' : t.sample ? '체험용 여행' : p.phase === 'after' ? '다녀온 여행' : p.phase === 'during' ? `지금 여행 중, ${p.day + 1}일차` : p.daysUntil === 0 ? '오늘 출발해요' : `출발까지 ${p.daysUntil}일`;
  const [menu, setMenu] = useState(false);
  const during = p?.phase === 'during' || !!t?.sample;
  const openTrip = () => {
    if (!t) return;
    switchTrip(t.id);
    go(during ? 'Home' : 'Plan');
  };
  /** 지우기 확인과 ⋯ 메뉴. */
  const extra = t ? (
    <>
      {confirmDel ? (
        <View testID="start-delete-confirm" style={{ marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line }}>
          <Text style={[s.body, { fontWeight: '700' }]}>&apos;{place}&apos; 여행을 지울까요?</Text>
          <Sub style={{ marginTop: 4 }}>일정과 결제 기록이 모두 지워지고 되돌릴 수 없어요.</Sub>
          <Row style={{ gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
            <Button small kind="secondary" title="취소" onPress={() => setConfirmDel(false)} testID="start-delete-cancel" />
            <Button small kind="danger" title="지우기" onPress={() => (deleteTrip(t.id), setConfirmDel(false))} testID="start-delete-ok" />
          </Row>
        </View>
      ) : null}
      <ActionMenu
        open={menu}
        title={place}
        onClose={() => setMenu(false)}
        items={[
          { icon: 'create-outline', title: '여행 정보 고치기', text: '도시, 날짜, 동행자', testID: 'start-edit', onPress: () => (switchTrip(t.id), go('TripSetup', { edit: true })) },
          { icon: 'trash-outline', title: '여행 지우기', danger: true, testID: 'start-delete', onPress: () => setConfirmDel(true) },
        ]}
      />
    </>
  ) : null;

  return (
    <Screen>
      {t && p && C.skin !== 'plain' ? (
        <TripHero
          city={ledgerOf(t.id)?.trip.stops?.[0]?.city ?? place}
          status={label}
          title={place}
          dates={`${range(t.startDate, t.days)}, ${t.days - 1}박 ${t.days}일`}
          menu={<DotsButton onPress={() => setMenu(true)} label="여행 고치기·지우기" testID="start-menu" color={C.skin === 'cover' ? C.onHero : C.mute} />}
          action={{ title: during ? '오늘 일정 보기' : '일정 보기', onPress: openTrip, testID: 'start-open' }}
        >
          {extra}
        </TripHero>
      ) : t && p ? (
        <Card testID="start-trip" style={{ padding: 22 }}>
          <Row>
            <Text style={[s.sub, { fontSize: Math.round(15 * C.font) }]} testID="start-dday">
              {label}
            </Text>
            <DotsButton onPress={() => setMenu(true)} label="여행 고치기·지우기" testID="start-menu" color={C.mute} />
          </Row>
          <Text style={{ color: C.ink, fontSize: Math.round(31 * C.font), lineHeight: Math.round(39 * C.font), fontWeight: '800' }} numberOfLines={2}>
            {place}
          </Text>
          <Text style={[s.body, { marginTop: 4 }]}>
            {range(t.startDate, t.days)}, {t.days - 1}박 {t.days}일
          </Text>
          <View style={{ marginTop: 18 }}>
            <Button title={during ? '오늘 일정 보기' : '일정 보기'} testID="start-open" onPress={openTrip} />
          </View>
          {extra}
        </Card>
      ) : (
        <Card testID="start-new-trip" style={{ padding: 22 }}>
          <Text style={[s.h, { marginBottom: 4 }]}>다가오는 여행이 없어요</Text>
          <Sub>도시와 날짜를 넣으면 일정을 짜 드려요.</Sub>
          <View style={{ marginTop: 16 }}>
            <Button title="새 여행 만들기" onPress={() => go('TripSetup')} testID="start-new" />
          </View>
        </Card>
      )}
      {t ? <RecsWidget ctx={ctx} /> : null}
      {t ? <GuideWidget ctx={ctx} /> : null}
      <SmallAd />
    </Screen>
  );
}

/** '12월 10일~14일', 달이 바뀌면 '12월 30일~1월 2일'. */
export function range(start: string, days: number): string {
  const a = new Date(`${start}T00:00:00Z`);
  const b = new Date(a.getTime() + (days - 1) * 86_400_000);
  const m = (d: Date) => `${d.getUTCMonth() + 1}월 `;
  return `${m(a)}${a.getUTCDate()}일~${a.getUTCMonth() === b.getUTCMonth() ? '' : m(b)}${b.getUTCDate()}일`;
}
