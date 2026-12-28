/**
 * 저장된 여행의 하루 경로 지도 (내 일정 관리 · 일정 탭).
 * 호텔(H) → 그날 장소 번호 핀 → 호텔. 항공편(✈️)은 지도에서 뺀다.
 * 일정을 고르면 그 장소 핀과 '앞 장소 → 그 장소' 구간을 강조색으로 굵게 그리고, 아래 띠에 이동 방법을 보여 준다.
 * 일정 목록에서 바로 계산하므로 일정을 고치면 경로도 바로 다시 그려진다.
 */
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { estimateTravel } from '@travel-one/core';
import { detailTargets, type PlanItem } from '../tripStops';
import type { TripPlaces } from '../memories';
import { MapTag, PinMap, type Pin } from './PinMap';
import { ChoiceChip } from './StopsEditor';
import { Sub, s } from './kit';
import { C } from './theme';

export type StopSel = { day: number; k: number } | null;
export type TripPlace = { country?: string; city?: string; snap?: TripPlaces };

const MODE_ICON: Record<string, string> = { 도보: '🚶', 대중교통: '🚇', 택시: '🚕' };

/** k번째 일정(그날 목록 기준)이 지도에서 몇 번 핀인지. 항공편은 null. */
export function dayPins(items: PlanItem[], day: number, place: TripPlace) {
  const targets = detailTargets(items, day, place);
  const hotel = targets[0]?.hotel ?? detailTargets([{ day, title: '숙소', category: '숙박', estimatedCost: 0 }], day, place)[0].hotel;
  const ks: number[] = [];
  targets.forEach((t, k) => {
    if (!t.flight) ks.push(k);
  });
  return { targets, hotel, ks };
}

export function TripRouteMap({ items, days, place, day, onDay, sel, onPin, onDetail, testID = 'trip-map' }: { items: PlanItem[]; days: number; place: TripPlace; day: number; onDay: (d: number) => void; sel: StopSel; onPin: (day: number, k: number) => void; onDetail?: () => void; testID?: string }) {
  const { targets, hotel, ks } = dayPins(items, day, place);
  const pins: Pin[] = [{ lat: hotel.lat, lng: hotel.lng, label: 'H', kind: 'hotel', name: hotel.name }, ...ks.map((k, n): Pin => ({ lat: targets[k].stop.lat, lng: targets[k].stop.lng, label: String(n + 1), name: targets[k].stop.name }))];
  const selN = sel && sel.day === day ? ks.indexOf(sel.k) : -1;
  const selT = selN >= 0 ? targets[ks[selN]] : null;
  const legOf = (k: number) => {
    const t = targets[k];
    if (t.from.lat === t.stop.lat && t.from.lng === t.stop.lng) return undefined;
    return t.stop.travel ?? estimateTravel(t.from, t.stop, t.info ?? { transitFare: 2000 });
  };
  const minutes = ks.reduce((a, k) => a + (legOf(k)?.minutes ?? 0), 0);
  const km = Math.round(ks.reduce((a, k) => a + (legOf(k)?.km ?? 0), 0) * 10) / 10;
  const leg = selT ? legOf(ks[selN]) : undefined;
  const flightSel = sel && sel.day === day && targets[sel.k]?.flight;
  const exact = !!place.snap;
  return (
    <View testID={testID}>
      <PinMap
        testID={testID}
        pins={pins}
        height={230}
        line={ks.length ? 'loop' : false}
        selected={selN >= 0 ? selN + 1 : null}
        focusLeg
        onPress={(i) => i > 0 && onPin(day, ks[i - 1])}
        badge={
          <>
            <MapTag text={`${day + 1}일차 · ${ks.length}곳${!ks.length ? '' : km > 0 || minutes > 0 ? ` · ${km}km · 이동 약 ${minutes}분` : ' · 이동 거리 계산 전'}`} />
            {!exact ? <MapTag text="대략적인 위치" /> : null}
            <MapTag text="기기에 저장됨 · 데이터 없이도 보여요" />
          </>
        }
      />
      {selT ? (
        <View testID={`${testID}-focus`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -2, marginBottom: 8, padding: 10, borderRadius: 12, borderWidth: 2, borderColor: C.spent, backgroundColor: C.card }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.spent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '900' }}>{selN + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontWeight: '800' }]} numberOfLines={1}>
              {selT.stop.emoji} {selT.stop.name}
            </Text>
            <Sub>
              {selT.from.emoji ?? '📍'} {selT.from.name}에서 {leg ? `${MODE_ICON[leg.mode] ?? ''} ${leg.mode} 약 ${leg.minutes}분 · ${leg.km}km` : '바로 옆이에요'}
            </Sub>
          </View>
          {onDetail ? (
            <Pressable onPress={onDetail} hitSlop={8} accessibilityRole="button" testID={`${testID}-to-card`}>
              <Text style={[s.sub, { color: C.accent, fontWeight: '800' }]}>자세히 ↓</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <Sub style={{ marginBottom: 8 }}>{flightSel ? '✈️ 항공 일정은 지도에 표시하지 않아요.' : ks.length ? '번호를 누르거나 아래 일정을 누르면 그 장소와 가는 길을 지도에 빨갛게 표시해요.' : '이날은 지도에 표시할 장소가 없어요.'}</Sub>
      )}
      {days > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 8 }}>
          {Array.from({ length: days }, (_, d) => (
            <ChoiceChip key={d} label={`${d + 1}일차`} on={d === day} onPress={() => onDay(d)} testID={`${testID}-day-${d}`} />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}
