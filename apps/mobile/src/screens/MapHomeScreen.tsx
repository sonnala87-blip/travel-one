/**
 * 화면 구조 B '지도 중심'의 첫 화면: 오늘 동선 지도가 위 절반, 아래 시트에 다음 일정·오늘 돈·시간표.
 * 핀을 누르면 장소 상세(길찾기·영업시간)가 열린다.
 */
import React, { useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { stopForDay } from '@travel-one/core';
import { useApp } from '../store';
import { PinMap, type Pin } from '../ui/PinMap';
import { PlaceDetail, type PlaceDetailTarget } from '../ui/PlaceDetail';
import { Button, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { useHomeCtx, useDayRoute, Widget } from './HomeScreen';
import { RecapPrompt } from './RecapScreen';

export function MapHomeScreen() {
  const { ledger: l } = useApp();
  const ctx = useHomeCtx();
  const route = useDayRoute(ctx);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState<number | null>(null);
  const [detail, setDetail] = useState<PlaceDetailTarget | null>(null);
  const stops = route.targets.filter((t) => !t.flight);
  const hotel = stops[0]?.hotel;
  const pins: Pin[] = [
    ...(hotel ? [{ lat: hotel.lat, lng: hotel.lng, label: 'H', kind: 'hotel' as const, name: '숙소' }] : []),
    ...stops.map((t, i) => ({ lat: t.stop.lat, lng: t.stop.lng, label: String(i + 1), name: t.stop.name })),
  ];
  const off = hotel ? 1 : 0;
  const city = stopForDay(l.trip, ctx.fromDay)?.city ?? l.trip.name;
  const day = ctx.ph.phase === 'during' ? `${l.today + 1}일차 · 오늘` : ctx.ph.phase === 'before' ? `출발 D-${ctx.ph.daysUntil} · 1일차 미리 보기` : '여행 끝';
  const minutes = stops.reduce((a, t) => a + (t.stop.travel?.minutes ?? 0), 0);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <Screen>
        <View style={{ marginHorizontal: -16, marginTop: -16 }} testID="maphome-map">
          {pins.length ? (
            <PinMap
              pins={pins}
              height={Math.round(height * 0.46)}
              line="loop"
              focusLeg
              selected={sel}
              onPress={(i) => {
                setSel(i);
                if (i >= off) setDetail(stops[i - off]);
              }}
              badge={
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={[s.sub, { backgroundColor: C.card, color: C.ink, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden', fontWeight: '700' }]}>
                    {city} · {day}
                  </Text>
                  {stops.length ? (
                    <Text style={[s.sub, { backgroundColor: C.card, color: C.ink, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' }]}>
                      {stops.length}곳{minutes ? ` · 이동 약 ${minutes}분` : ''}
                    </Text>
                  ) : null}
                </View>
              }
            />
          ) : (
            <View style={{ height: 160, alignItems: 'center', justifyContent: 'center', backgroundColor: C.soft }}>
              <Sub>오늘 지도에 그릴 일정이 없어요</Sub>
              <View style={{ height: 8 }} />
              <Button small title="일정 추가하기" onPress={() => ctx.go('Plan')} />
            </View>
          )}
        </View>
        <View style={{ height: 4, width: 40, borderRadius: 2, backgroundColor: C.line, alignSelf: 'center', marginTop: 4 }} />
        <Sub style={{ textAlign: 'center' }}>핀을 누르면 장소 정보와 가는 길이 나와요 · 기기에 저장돼 데이터 없이도 보여요</Sub>
        <RecapPrompt />
        <Widget id="next" ctx={ctx} half={false} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Widget id="todaySpent" ctx={ctx} half />
          </View>
          <View style={{ flex: 1 }}>
            <Widget id="weather" ctx={ctx} half />
          </View>
        </View>
        <Widget id="timeline" ctx={ctx} half={false} />
        <Widget id="budget" ctx={ctx} half={false} />
      </Screen>
      <PlaceDetail target={detail} onClose={() => setDetail(null)} />
    </View>
  );
}
