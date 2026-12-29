/**
 * 코스 장소·맛집 상세: 사진(거리뷰), 주소·연락처·이메일, 메뉴, 지도(그날 동선), 앞 장소에서 가는 방법(내비).
 *
 * 사진·정확한 주소·연락처·이메일은 실제 장소 API(Google Places)가 붙어야 채워진다. 지금은
 * 예시 데이터라 동네 수준의 주소와 대표 메뉴만 있고, 거리뷰·지도·길찾기는 키 없이 열리는 Google 지도 링크로 연다.
 */
import React from 'react';
import { Image, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { estimateTravel, mapUrl, routeSteps, streetViewUrl, type CityInfo, type CourseStop, type Travel } from '@travel-one/core';
import { RefPhoto, usePhoto } from './RefPhoto';
import { TransitSheet, type TransitRequest } from './TransitSheet';
import { priceText, won } from '../format';
import { useBackHandler } from '../backNav';
import { Button, Card, H, Ico, Row, Sub, em, s } from './kit';
import { OffSeasonNote } from './RegionInfo';
import { C } from './theme';
import { PinMap } from './PinMap';
import { useModalInsets } from './modalInsets';
import { RouteButton } from './RouteButton';
import { inKorea, navTo } from '../navLinks';

type Pt = { lat: number; lng: number; name: string; emoji?: string; query?: string };

export interface PlaceDetailTarget {
  /** 위치를 몰라 도시 가운데로 둔 곳. */
  guess?: boolean;
  stop: CourseStop;
  /** 그날 동선에서 앞 장소 (첫 장소면 호텔). */
  from: Pt;
  /** 다음 장소 (마지막이면 호텔). */
  next?: Pt & { travel?: Travel };
  /** 그날 동선 전체 (지도에 표시). */
  route: Pt[];
  hotel: Pt;
  /** 몇 일차 몇 번째인지. */
  label: string;
  city: string;
  /** 단계별 안내에 쓰는 도시 교통 정보. */
  info?: Pick<CityInfo, 'transitTip' | 'transitFare'>;
}

const MODE_ICON: Record<Travel['mode'], string> = { 도보: '🚶', 대중교통: '🚇', 택시: '🚕' };
const MEAL: Record<NonNullable<CourseStop['meal']>, string> = { lunch: '점심', dinner: '저녁', snack: '간식' };
const KIND: Record<string, string> = { sight: '명소', food: '맛집', cafe: '카페', market: '시장', shopping: '쇼핑', night: '야경·야시장', nature: '자연·공원', hotel: '숙소' };

const open = (url: string) => {
  Linking.openURL(url).catch(() => {});
};

export function PlaceDetail({ target, onClose }: { target: PlaceDetailTarget | null; onClose: () => void }) {
  // 웹 브라우저 뒤로 가기로도 닫힌다 (안드로이드 뒤로 버튼은 onRequestClose)
  useBackHandler(!!target, onClose);
  return (
    <Modal visible={!!target} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      {target ? <Body t={target} onClose={onClose} /> : null}
    </Modal>
  );
}

function Body({ t, onClose }: { t: PlaceDetailTarget; onClose: () => void }) {
  const st = t.stop;
  const query = `${st.name} ${t.city}`;
  const tr = st.travel;
  const inset = useModalInsets(true);
  const [transit, setTransit] = React.useState<TransitRequest | null>(null);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TransitSheet req={transit} onClose={() => setTransit(null)} />
      <Row style={{ paddingHorizontal: 16, paddingTop: 12 + inset.top, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <Text style={[s.body, { fontWeight: '800', flex: 1 }]} numberOfLines={1}>
          {st.name}
        </Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" testID="detail-close">
          <Text style={{ fontSize: 22, color: C.mute }}>✕</Text>
        </Pressable>
      </Row>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 + inset.bottom }}>
        {/* 사진: 실제 장소 API가 붙으면 photoUrl(가게 간판·거리뷰 사진), 없으면 위키백과 대표 사진, 그것도 없으면 거리뷰 */}
        {st.photoUrl ? (
          <Image source={{ uri: st.photoUrl }} style={{ width: '100%', height: 200, borderRadius: 12 }} resizeMode="cover" />
        ) : (
          <TopPhoto st={st} city={t.city} />
        )}

        <Card>
          <Sub>
            {t.label} · {st.meal ? MEAL[st.meal] : KIND[st.kind] ?? ''} · {st.start}~{st.end}
          </Sub>
          <Text style={[s.body, { fontWeight: '800', fontSize: 20, marginTop: 2 }]}>
            {em(st.emoji)}
            {st.name}
          </Text>
          <Sub>{[st.note, st.rating ? `★ ${st.rating}` : '', priceText(st.cost, st.costUnknown)].filter(Boolean).join(' · ')}</Sub>
          {st.tip ? <Sub style={{ color: C.accent, marginTop: 4 }}>{em('💡')}{st.tip}</Sub> : null}
          {st.offSeason ? <OffSeasonNote text={st.offSeason} /> : null}
        </Card>

        <Card>
          <H>정보</H>
          <InfoRow icon="📍" label="주소" value={st.address ?? '정보 없음'} hint={st.approximateAddress ? '대략적인 위치예요. 정확한 번지는 지도에서 한 번 더 확인해 주세요.' : undefined} onPress={() => open(mapUrl(query))} action="지도" />
          <InfoRow icon="🕘" label="운영 시간" value={st.hours ?? '정보 없음'} />
          <InfoRow icon="📞" label="연락처" value={st.phone ?? '확인된 정보 없음'} onPress={st.phone ? () => open(`tel:${st.phone}`) : undefined} action={st.phone ? '전화' : undefined} muted={!st.phone} />
          <InfoRow icon="✉️" label="이메일" value={st.email ?? '확인된 정보 없음'} onPress={st.email ? () => open(`mailto:${st.email}`) : undefined} action={st.email ? '메일' : undefined} muted={!st.email} />
          {st.website ? <InfoRow icon="🌐" label="웹사이트" value={st.website} onPress={() => open(st.website as string)} action="열기" /> : null}
          {st.source ? <InfoRow icon="🔎" label="확인한 곳" value={st.source.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]} onPress={() => open(st.source as string)} action="열기" /> : null}
          <View style={{ marginTop: 8 }}>
            <Button small kind="secondary" title="구글 지도에서 사진·리뷰·연락처 보기" onPress={() => open(mapUrl(query))} testID="detail-map" />
          </View>
        </Card>

        {st.menu?.length ? (
          <Card testID="detail-menu">
            <H>대표 메뉴</H>
            {st.menu.map((m) => (
              <Row key={m.name} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.soft }}>
                <Text style={[s.body, { flex: 1 }]}>{m.name}</Text>
                <Text style={[s.body, s.num]}>{m.price}</Text>
              </Row>
            ))}
            <Sub style={{ marginTop: 6 }}>예시 가격이에요. 실제 가격은 가게에서 확인해 주세요.</Sub>
          </Card>
        ) : null}

        <Card>
          <H>지도 · 이날 동선</H>
          <MiniMap route={t.route} hotel={t.hotel} focus={st} />
          <Sub>숙소에서 출발해 번호 순서로 돌아요. 주황색 번호가 이 장소예요.</Sub>
        </Card>

        <Card testID="detail-directions">
          <H>가는 방법</H>
          <Text style={[s.body, { fontWeight: '700' }]}>
            {em(t.from.emoji ?? '📍')}
            {t.from.name} → {em(st.emoji)}
            {st.name}
          </Text>
          {(() => {
            const leg = tr ?? (t.from.lat !== st.lat || t.from.lng !== st.lng ? estimateTravel(t.from, st, t.info ?? { transitFare: 2000 }) : undefined);
            if (!leg) return <Sub>앞 일정과 같은 곳이에요.</Sub>;
            return (
              <>
                <Sub>
                  {em(MODE_ICON[leg.mode])}
                  {leg.mode} 약 {leg.minutes}분 · {leg.km}km{leg.cost ? ` · 1인 약 ${won(leg.cost)}` : ''}
                </Sub>
                <View style={{ marginTop: 8 }}>
                  <Button
                    small
                    kind="secondary"
                    title="🚇 타는 곳·노선·출구·요금·대안 자세히"
                    onPress={() => setTransit({ from: t.from, to: { lat: st.lat, lng: st.lng, name: st.name, emoji: st.emoji }, travel: leg, city: t.city, fare: t.info?.transitFare, label: t.label })}
                    testID="detail-transit"
                  />
                </View>
                <View style={{ marginTop: 10 }} testID="detail-steps">
                  {routeSteps(t.from, st, leg, t.info).map((x, i, all) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={{ alignItems: 'center', width: 28 }}>
                        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }}>
                          {C.icon === 'emoji' ? <Text style={{ fontSize: 14 }}>{x.icon}</Text> : <Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>{i + 1}</Text>}
                        </View>
                        {i < all.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 10, backgroundColor: C.line }} /> : null}
                      </View>
                      <View style={{ flex: 1, paddingBottom: 12 }}>
                        <Text style={[s.body, { fontWeight: '700' }]}>
                          {C.icon === 'emoji' ? `${i + 1}. ` : ''}
                          {x.title}
                        </Text>
                        <Sub>{x.text}</Sub>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            );
          })()}
          <Text style={[s.sub, { fontWeight: '700', color: C.ink, marginTop: 4, marginBottom: 6 }]}>참고 사진</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <RefPhoto name={t.from.name} city={t.city} height={110} caption={`출발 · ${t.from.name}`} />
              <Button small kind="ghost" title="출발지 거리뷰" onPress={() => open(streetViewUrl(t.from))} />
            </View>
            <View style={{ flex: 1 }}>
              <RefPhoto name={st.name} city={t.city} height={110} caption={`도착 · ${st.name}`} />
              <Button small kind="ghost" title="도착지 거리뷰" onPress={() => open(streetViewUrl(st))} testID="detail-arrive-sv" />
            </View>
          </View>
          <View style={{ marginTop: 8 }}>
            <RouteButton title={`길찾기 (${tr?.mode ?? '대중교통'})`} from={t.from} to={navTo(t)} mode={tr?.mode} testID="detail-nav" />
          </View>
          {t.next ? (
            <View style={{ marginTop: 12 }}>
              <Sub>다음: {em(t.next.emoji)}
                {t.next.name}{t.next.travel ? ` · ${t.next.travel.mode} ${t.next.travel.minutes}분` : ''}</Sub>
              <View style={{ marginTop: 6 }}>
                <RouteButton small kind="secondary" title="다음 장소로 길찾기" from={st} to={t.next} mode={t.next.travel?.mode} testID="detail-nav-next" />
              </View>
            </View>
          ) : null}
          <Sub style={{ marginTop: 8 }}>길찾기를 누르면 {inKorea(st) ? '네이버 지도나 카카오맵' : 'Google 지도'}에서 실제 경로와 환승을 안내해요.</Sub>
        </Card>
      </ScrollView>
    </View>
  );
}

function TopPhoto({ st, city }: { st: CourseStop; city: string }) {
  const p = usePhoto(st.name, city);
  if (p)
    return (
      <View>
        <RefPhoto name={st.name} city={city} height={200} testID="detail-photo" />
        <Button small kind="ghost" title="📷 거리뷰로 간판·건물 보기" onPress={() => open(streetViewUrl(st))} testID="detail-streetview" />
      </View>
    );
  return (
    <Pressable onPress={() => open(streetViewUrl(st))} accessibilityRole="button" testID="detail-streetview" style={{ height: 180, borderRadius: 12, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
      {C.icon === 'emoji' ? <Text style={{ fontSize: 56 }}>{st.emoji}</Text> : <Ico name="camera" size={30} color={C.mute} />}
      <Text style={[s.body, { fontWeight: '700', color: C.accent }]}>거리뷰로 간판·건물 보기 ›</Text>
      <Sub>{p === undefined ? '사진 찾는 중…' : '가게 사진은 장소 API 연결 후 이 자리에 바로 보여요'}</Sub>
    </Pressable>
  );
}

function InfoRow({ icon, label, value, hint, onPress, action, muted }: { icon: string; label: string; value: string; hint?: string; onPress?: () => void; action?: string; muted?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.soft }} accessibilityRole={onPress ? 'button' : undefined}>
      {C.icon === 'emoji' ? <Text style={{ fontSize: 18, width: 24 }}>{icon}</Text> : null}
      <View style={{ flex: 1 }}>
        <Sub>{label}</Sub>
        <Text style={[s.body, muted && { color: C.mute }]}>{value}</Text>
        {hint ? <Sub>{hint}</Sub> : null}
      </View>
      {action ? <Text style={[s.body, { color: C.accent, fontWeight: '700' }]}>{action} ›</Text> : null}
    </Pressable>
  );
}

/** 이날 동선 지도 (숙소에서 출발해 번호 순서로). */
export function MiniMap({ route, hotel, focus, height = 220 }: { route: Pt[]; hotel: Pt; focus?: { lat: number; lng: number; name?: string }; height?: number }) {
  const at = focus ? route.findIndex((p) => p.lat === focus.lat && p.lng === focus.lng && (!focus.name || p.name === focus.name)) : -1;
  return (
    <PinMap
      testID="detail-minimap"
      height={height}
      line="loop"
      focusLeg
      selected={at >= 0 ? at + 1 : null}
      pins={[{ lat: hotel.lat, lng: hotel.lng, label: 'H', kind: 'hotel', name: hotel.name }, ...route.map((p, i) => ({ lat: p.lat, lng: p.lng, label: String(i + 1), name: p.name }))]}
    />
  );
}
