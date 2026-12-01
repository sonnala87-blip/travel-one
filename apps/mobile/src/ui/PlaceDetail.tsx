/**
 * 코스 장소·맛집 상세: 사진(거리뷰), 주소·연락처·이메일, 메뉴, 지도(그날 동선), 앞 장소에서 가는 방법(내비).
 *
 * 사진·정확한 주소·연락처·이메일은 실제 장소 API(Google Places)가 붙어야 채워진다. 지금은
 * 예시 데이터라 동네 수준의 주소와 대표 메뉴만 있고, 거리뷰·지도·길찾기는 키 없이 열리는 Google 지도 링크로 연다.
 */
import React from 'react';
import { Image, Linking, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { directionsUrl, mapUrl, streetViewUrl, type CourseStop, type Travel } from '@travel-one/core';
import { won } from '../format';
import { useBackHandler } from '../backNav';
import { Button, Card, H, Row, Sub, s } from './kit';
import { C } from './theme';

type Pt = { lat: number; lng: number; name: string; emoji?: string };

export interface PlaceDetailTarget {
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
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Row style={{ paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: C.line }}>
        <Text style={[s.body, { fontWeight: '800', flex: 1 }]} numberOfLines={1}>
          {st.name}
        </Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" testID="detail-close">
          <Text style={{ fontSize: 22, color: C.mute }}>✕</Text>
        </Pressable>
      </Row>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}>
        {/* 사진: 실제 장소 API가 붙으면 photoUrl(가게 간판·거리뷰 사진)을 보여 준다 */}
        {st.photoUrl ? (
          <Image source={{ uri: st.photoUrl }} style={{ width: '100%', height: 200, borderRadius: 12 }} resizeMode="cover" />
        ) : (
          <Pressable onPress={() => open(streetViewUrl(st))} accessibilityRole="button" testID="detail-streetview" style={{ height: 180, borderRadius: 12, backgroundColor: '#e9eef6', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Text style={{ fontSize: 56 }}>{st.emoji}</Text>
            <Text style={[s.body, { fontWeight: '700', color: C.accent }]}>📷 거리뷰로 간판·건물 보기 ›</Text>
            <Sub>가게 사진은 장소 API 연결 후 이 자리에 바로 보여요</Sub>
          </Pressable>
        )}

        <Card>
          <Sub>
            {t.label} · {st.meal ? MEAL[st.meal] : KIND[st.kind] ?? ''} · {st.start}~{st.end}
          </Sub>
          <Text style={[s.body, { fontWeight: '800', fontSize: 20, marginTop: 2 }]}>
            {st.emoji} {st.name}
          </Text>
          <Sub>{[st.note, st.rating ? `★ ${st.rating}` : '', st.cost ? `1인 약 ${won(st.cost)}` : '무료'].filter(Boolean).join(' · ')}</Sub>
          {st.tip ? <Sub style={{ color: C.accent, marginTop: 4 }}>💡 {st.tip}</Sub> : null}
        </Card>

        <Card>
          <H>정보</H>
          <InfoRow icon="📍" label="주소" value={st.address ?? '정보 없음'} hint={st.approximateAddress ? '대략적인 위치예요. 정확한 번지는 장소 API 연결 후 표시돼요.' : undefined} onPress={() => open(mapUrl(query))} action="지도" />
          <InfoRow icon="🕘" label="운영 시간" value={st.hours ?? '정보 없음'} />
          <InfoRow icon="📞" label="연락처" value={st.phone ?? '장소 API 연결 후 표시'} onPress={st.phone ? () => open(`tel:${st.phone}`) : undefined} action={st.phone ? '전화' : undefined} muted={!st.phone} />
          <InfoRow icon="✉️" label="이메일" value={st.email ?? '장소 API 연결 후 표시'} onPress={st.email ? () => open(`mailto:${st.email}`) : undefined} action={st.email ? '메일' : undefined} muted={!st.email} />
          {st.website ? <InfoRow icon="🌐" label="웹사이트" value={st.website} onPress={() => open(st.website as string)} action="열기" /> : null}
          <View style={{ marginTop: 8 }}>
            <Button small kind="secondary" title="구글 지도에서 사진·리뷰·연락처 보기" onPress={() => open(mapUrl(query))} testID="detail-map" />
          </View>
        </Card>

        {st.menu?.length ? (
          <Card testID="detail-menu">
            <H>대표 메뉴</H>
            {st.menu.map((m) => (
              <Row key={m.name} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#eef1f5' }}>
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
          <Sub style={{ marginTop: 6 }}>🏨 호텔에서 출발해 번호 순서로 돌아요. 빨간 점이 이 장소예요.</Sub>
        </Card>

        <Card testID="detail-directions">
          <H>가는 방법</H>
          <Text style={[s.body, { fontWeight: '700' }]}>
            {t.from.emoji ?? '📍'} {t.from.name} → {st.emoji} {st.name}
          </Text>
          {tr ? (
            <Sub>
              {MODE_ICON[tr.mode]} {tr.mode} 약 {tr.minutes}분 · {tr.km}km{tr.cost ? ` · 1인 약 ${won(tr.cost)}` : ''}
            </Sub>
          ) : null}
          <View style={{ marginTop: 8 }}>
            <Button small title={`🧭 길찾기 (${tr?.mode ?? '대중교통'})`} onPress={() => open(directionsUrl(t.from, st, tr?.mode ?? '대중교통'))} testID="detail-nav" />
          </View>
          {t.next ? (
            <View style={{ marginTop: 12 }}>
              <Sub>다음: {t.next.emoji ?? ''} {t.next.name}{t.next.travel ? ` · ${MODE_ICON[t.next.travel.mode]} ${t.next.travel.mode} ${t.next.travel.minutes}분` : ''}</Sub>
              <View style={{ marginTop: 6 }}>
                <Button small kind="secondary" title="다음 장소로 길찾기" onPress={() => open(directionsUrl(st, t.next as Pt, t.next?.travel?.mode ?? '대중교통'))} testID="detail-nav-next" />
              </View>
            </View>
          ) : null}
          <Sub style={{ marginTop: 8 }}>길찾기를 누르면 구글 지도 앱(또는 웹)에서 실제 경로·환승을 안내해요.</Sub>
        </Card>
      </ScrollView>
    </View>
  );
}

function InfoRow({ icon, label, value, hint, onPress, action, muted }: { icon: string; label: string; value: string; hint?: string; onPress?: () => void; action?: string; muted?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eef1f5' }} accessibilityRole={onPress ? 'button' : undefined}>
      <Text style={{ fontSize: 18, width: 24 }}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Sub>{label}</Sub>
        <Text style={[s.body, muted && { color: C.mute }]}>{value}</Text>
        {hint ? <Sub>{hint}</Sub> : null}
      </View>
      {action ? <Text style={[s.body, { color: C.accent, fontWeight: '700' }]}>{action} ›</Text> : null}
    </Pressable>
  );
}

/** 그날 동선을 좌표 비율 그대로 그린 작은 지도 (지도 타일 없이, 키 없이 동작). */
export function MiniMap({ route, hotel, focus, height = 200 }: { route: Pt[]; hotel: Pt; focus?: { lat: number; lng: number }; height?: number }) {
  const [w, setW] = React.useState(0);
  const pts = [hotel, ...route];
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const pad = 22;
  // 위도 1도와 경도 1도의 실제 길이 차이를 맞춘다
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = Math.max(1e-6, (maxLng - minLng) * k);
  const spanY = Math.max(1e-6, maxLat - minLat);
  const scale = w ? Math.min((w - pad * 2) / spanX, (height - pad * 2) / spanY) : 0;
  const offX = w ? (w - spanX * scale) / 2 : 0;
  const offY = (height - spanY * scale) / 2;
  const xy = (p: { lat: number; lng: number }) => ({ x: offX + (p.lng - minLng) * k * scale, y: offY + (maxLat - p.lat) * scale });
  const path = [hotel, ...route, hotel].map(xy);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height, borderRadius: 12, backgroundColor: '#eef3ea', overflow: 'hidden', borderWidth: 1, borderColor: C.line }} testID="detail-minimap">
      {w
        ? path.slice(1).map((b, i) => {
            const a = path[i];
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            const ang = Math.atan2(b.y - a.y, b.x - a.x);
            return <View key={`l${i}`} style={{ position: 'absolute', left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 1, width: len, height: 2, backgroundColor: i === path.length - 2 ? '#b9bfc7' : C.accent, opacity: 0.6, transform: [{ rotate: `${ang}rad` }] }} />;
          })
        : null}
      {w ? (
        <>
          <Dot p={xy(hotel)} label="🏨" bg="#fff" />
          {route.map((p, i) => {
            const on = !!focus && Math.abs(p.lat - focus.lat) < 1e-9 && Math.abs(p.lng - focus.lng) < 1e-9;
            return <Dot key={`d${i}`} p={xy(p)} label={String(i + 1)} bg={on ? C.spent : C.ink} big={on} />;
          })}
        </>
      ) : null}
    </View>
  );
}

function Dot({ p, label, bg, big }: { p: { x: number; y: number }; label: string; bg: string; big?: boolean }) {
  const d = big ? 28 : 22;
  return (
    <View style={{ position: 'absolute', left: p.x - d / 2, top: p.y - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' }}>
      <Text style={{ color: bg === '#fff' ? C.ink : '#fff', fontSize: big ? 13 : 11, fontWeight: '800' }}>{label}</Text>
    </View>
  );
}
