/**
 * 화면 구조 '지도 중심'의 첫 화면: 오늘 다닐 곳이 지도에 가득, 아래에는 고른 장소 하나만 (시안 A, Son 2026-12-29).
 * 핀을 누르거나 '다른 곳 보기'로 장소를 바꾸고, 길찾기와 장소 정보로 간다.
 */
import React, { useState } from 'react';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { stopForDay } from '@travel-one/core';
import { useApp } from '../store';
import { PinMap, type Pin } from '../ui/PinMap';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { Button, NUM_FONT, Row, s } from '../ui/kit';
import { MenuButton } from '../ui/MenuButton';
import { RouteButton } from '../ui/RouteButton';
import { navTo } from '../navLinks';
import { C } from '../ui/theme';
import { useDayRoute, useHomeCtx } from './HomeScreen';
import { RecapPrompt } from './RecapScreen';

export function MapHomeScreen() {
  const { ledger: l } = useApp();
  const ctx = useHomeCtx();
  const route = useDayRoute(ctx);
  const insets = useSafeAreaInsets();
  const [h, setH] = useState(0);
  const [sheet, setSheet] = useState(190);
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const stops = route.targets.map((t, k) => ({ t, item: route.list[k] })).filter((x) => !x.t.flight);
  const firstOpen = Math.max(0, stops.findIndex((x) => !x.item.isPaid));
  const [picked, setPicked] = useState<number | null>(null);
  const at = Math.min(picked ?? firstOpen, Math.max(0, stops.length - 1));
  const cur = stops[at];
  const hotel = stops[0]?.t.hotel;
  const pins: Pin[] = [
    ...(hotel ? [{ lat: hotel.lat, lng: hotel.lng, label: 'H', kind: 'hotel' as const, name: hotel.name }] : []),
    ...stops.map((x, i) => ({ lat: x.t.stop.lat, lng: x.t.stop.lng, label: String(i + 1), name: x.t.stop.name })),
  ];
  const city = stopForDay(l.trip, ctx.fromDay)?.city ?? l.trip.name;
  const day = ctx.ph.phase === 'during' ? `${l.today + 1}일차` : ctx.ph.phase === 'before' ? '1일차 미리 보기' : '여행 끝';
  const same = !cur || (!cur.t.guess && cur.t.from.lat === cur.t.stop.lat && cur.t.from.lng === cur.t.stop.lng);
  const box = { backgroundColor: C.card, boxShadow: '0px 2px 10px rgba(43,36,25,0.18)' };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }} onLayout={(e: LayoutChangeEvent) => setH(Math.round(e.nativeEvent.layout.height))}>
      {h > 0 && pins.length ? (
        <View testID="maphome-map">
          <PinMap testID="maphome" pins={pins} height={h} full inset={{ top: insets.top + 66, bottom: sheet + 24 }} line="loop" focusLeg selected={cur ? at + 1 : null} onPress={(i) => i > 0 && setPicked(i - 1)} />
        </View>
      ) : null}
      <View style={{ position: 'absolute', left: 14, right: 14, top: insets.top + 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }} pointerEvents="box-none">
        <View style={[box, { borderRadius: 22, minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 }]}>
          <Text style={[s.body, { fontWeight: '700' }]}>
            {city} {day}
          </Text>
        </View>
        <View style={[box, { borderRadius: 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', paddingLeft: 6 }]}>
          <MenuButton />
        </View>
      </View>
      <View style={{ position: 'absolute', left: 14, right: 14, bottom: 14, gap: 10 }} onLayout={(e) => setSheet(Math.round(e.nativeEvent.layout.height))} pointerEvents="box-none">
        <RecapPrompt />
        <View style={[box, { borderRadius: C.radius, padding: 20 }]} testID="maphome-card">
          {cur ? (
            <>
              <Pressable onPress={() => setDetail(cur.t)} accessibilityRole="button" accessibilityHint="장소 정보 보기" testID="maphome-detail">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 }}>
                  {cur.item.time ? <Text style={{ fontFamily: NUM_FONT, fontSize: Math.round(24 * C.font), fontWeight: '800', color: C.ink }}>{cur.item.time}</Text> : null}
                  <Text style={{ fontSize: Math.round(18 * C.font), lineHeight: Math.round(26 * C.font), fontWeight: '700', color: C.ink, flexShrink: 1 }}>{cur.item.title}</Text>
                </View>
                <Text style={[s.sub, { marginTop: 2 }]}>{[cur.item.place, cur.item.transport].filter(Boolean).join(', ')}</Text>
              </Pressable>
              <Row style={{ gap: 8, marginTop: 14 }}>
                <View style={{ flex: 1 }}>{same ? <Button title="장소 정보" onPress={() => setDetail(cur.t)} testID="maphome-info" /> : <RouteButton from={cur.t.from} to={navTo(cur.t)} mode={cur.t.stop.travel?.mode} testID="maphome-route" />}</View>
                {stops.length > 1 ? (
                  <View style={{ flex: 1 }}>
                    <Button kind="secondary" title="다른 곳 보기" onPress={() => setPicked((at + 1) % stops.length)} testID="maphome-next" />
                  </View>
                ) : null}
              </Row>
            </>
          ) : (
            <>
              <Text style={[s.body, { fontWeight: '700' }]}>지도에 그릴 일정이 없어요</Text>
              <View style={{ marginTop: 12 }}>
                <Button title="일정 추가하기" onPress={() => ctx.go('Plan')} />
              </View>
            </>
          )}
        </View>
      </View>
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
    </View>
  );
}
