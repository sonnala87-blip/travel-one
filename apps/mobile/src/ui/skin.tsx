/**
 * 화면 모양(C.skin) 조각: 1안 '오늘의 승차권'(ticket)과 2안 '여행지의 첫 장'(cover)의 홈·오늘·일정·지도가 같이 쓴다.
 * 원래 모양(plain)에서는 Panel이 보통 카드와 같다.
 */
import React from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Line as SvgLine } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { C } from './theme';
import { Button, Card, Row, s } from './kit';
import { CityScene } from './CityScene';

type IonName = React.ComponentProps<typeof Ionicons>['name'];
const f = (n: number) => Math.round(n * C.font);

/** 카드 한 칸. 2안에서는 카드 대신 위에 선 하나만 긋는다. */
export function Panel({ children, style, onPress, testID, line = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string; line?: boolean }) {
  if (C.skin !== 'cover')
    return (
      <Card style={style} onPress={onPress} testID={testID}>
        {children}
      </Card>
    );
  return (
    <Card onPress={onPress} testID={testID} style={[{ paddingVertical: 16 }, style, { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, boxShadow: undefined, paddingHorizontal: 8, borderTopWidth: line ? 1 : 0, borderTopColor: C.line }]}>
      {children}
    </Card>
  );
}

/** 승차권 자르는 선: 양쪽 반달 홈과 점선. pad는 카드 안쪽 여백. 2안에서는 그리지 않는다. */
export function Cut({ pad = C.pad, gap = 12 }: { pad?: number; gap?: number }) {
  if (C.skin !== 'ticket') return <View style={{ height: gap }} />;
  const notch = (left: boolean) => (
    <View style={{ width: 10, height: 20, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: left ? -10 : 0, width: 20, height: 20, borderRadius: 10, backgroundColor: C.bg, borderWidth: C.cardBorder, borderColor: C.cardBorderColor }} />
    </View>
  );
  // 카드 테두리가 있으면 홈이 테두리를 덮게 그만큼 밖으로
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: -pad - C.cardBorder, marginVertical: gap }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {notch(true)}
      <View style={{ flex: 1, height: 2, marginHorizontal: 9 }}>
        <Svg width="100%" height={2}>
          <SvgLine x1="0" y1="1" x2="100%" y2="1" stroke={C.line} strokeWidth={2} strokeDasharray="7 5" />
        </Svg>
      </View>
      {notch(false)}
    </View>
  );
}

/** 큰 시각 (강조색). 고른 제목 글꼴로 나온다. */
export function BigTime({ children, size = C.skin === 'cover' ? 40 : 43 }: { children: React.ReactNode; size?: number }) {
  return <Text style={{ fontSize: f(size), lineHeight: f(size * 1.18), fontWeight: '800', color: C.accentInk, letterSpacing: C.skin === 'cover' ? -1 : 0 }}>{children}</Text>;
}

/** 아이콘 + 흐린 글 한 줄 (이동 수단 등). */
export function IconLine({ icon, text }: { icon?: IonName; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
      {icon ? <Ionicons name={icon} size={20} color={C.mute} /> : null}
      <Text style={[s.sub, { fontSize: f(15), lineHeight: f(22), flexShrink: 1 }]}>{text}</Text>
    </View>
  );
}

/** 이동 수단 글 → 아이콘. */
export function transportIcon(t?: string): IonName {
  if (!t) return 'navigate-outline';
  if (/도보|걸어/.test(t)) return 'walk-outline';
  if (/항공|비행/.test(t)) return 'airplane-outline';
  if (/버스|리무진/.test(t)) return 'bus-outline';
  if (/택시|자차|렌터카|자동차|운전|우버|그랩/.test(t)) return 'car-outline';
  if (/페리|배|보트/.test(t)) return 'boat-outline';
  return 'train-outline';
}

export interface HeroProps {
  city?: string;
  status: string;
  title: string;
  dates: string;
  /** 오른쪽 위 ⋯ 버튼. */
  menu?: React.ReactNode;
  action: { title: string; onPress: () => void; testID?: string };
  /** 버튼 아래 (지우기 확인 등). */
  children?: React.ReactNode;
  /** 화면 가장자리까지 채우려고 상쇄할 여백. */
  bleed?: number;
}

/** 홈 맨 위 여행 한 장. */
export function TripHero({ city, status, title, dates, menu, action, children, bleed = 16 }: HeroProps) {
  const cover = C.skin === 'cover';
  const ink = cover ? C.onHero : C.ink;
  const statusInk = cover ? C.onHero : C.accentInk;
  const copy = (
    <>
      <Row>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1, minHeight: 32 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusInk }} />
          <Text style={{ color: statusInk, fontWeight: '700', fontSize: f(15) }} testID="start-dday">
            {status}
          </Text>
        </View>
        {menu}
      </Row>
      <Text style={{ color: ink, fontSize: f(cover ? 38 : 34), lineHeight: f(cover ? 54 : 44), fontWeight: '800', letterSpacing: -0.5 }} numberOfLines={2}>
        {title}
      </Text>
      <Text style={{ color: cover ? C.heroMute : C.mute, fontSize: f(15), lineHeight: f(22), marginTop: 2 }}>{dates}</Text>
    </>
  );
  const button = <Button title={action.title} icon="arrow-forward" onPress={action.onPress} testID={action.testID} />;
  if (cover)
    return (
      <View testID="start-trip">
        <View style={{ marginHorizontal: -bleed, marginTop: -bleed, backgroundColor: C.hero }}>
          <View style={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 18 }}>{copy}</View>
          <CityScene city={city} on="hero" />
        </View>
        <View style={{ marginTop: 18 }}>{button}</View>
        {children}
      </View>
    );
  return (
    <Card testID="start-trip" style={{ padding: 0, overflow: 'hidden' }}>
      <View style={{ backgroundColor: C.bg }}>
        <CityScene city={city} />
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20 }}>
        {copy}
        <Cut pad={20} gap={10} />
        {button}
        {children}
      </View>
    </Card>
  );
}
