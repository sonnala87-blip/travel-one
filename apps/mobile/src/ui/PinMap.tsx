/**
 * 번호 핀 지도: 장소 좌표를 상자에 맞춰 번호 핀으로 그리고, 핀을 누르면 onPress(i).
 * 지도 타일 없이(키·사용량 제한 없음) 물줄기·큰길 배경 위에 그린다. 경도는 위도에 맞춰 줄여 모양이 실제와 같다.
 * line: 핀을 순서대로 잇는다 (코스 경로). 'loop'면 마지막 핀에서 첫 핀(호텔)으로 돌아오는 선도.
 * focusLeg: 고른 핀이 있으면 앞 핀 → 고른 핀 구간을 굵은 강조색으로, 나머지 경로는 옅게, 고른 핀 둘레에 고리를 그린다.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { C } from './theme';

export interface Pin {
  lat: number;
  lng: number;
  /** 핀 안 글자 (번호·이모지). */
  label: string;
  /** hotel·center는 다른 모양. */
  kind?: 'pin' | 'hotel' | 'center';
  /** 접근성·길게 누를 때 이름. */
  name?: string;
  dim?: boolean;
}

export function PinMap({ pins, height = 210, line, selected, onPress, badge, testID, focusLeg }: { pins: Pin[]; height?: number; line?: boolean | 'loop'; selected?: number | null; onPress?: (i: number) => void; badge?: React.ReactNode; testID?: string; focusLeg?: boolean }) {
  const [w, setW] = React.useState(0);
  const dark = C.dark;
  const land = dark ? '#16201d' : '#e6efe9';
  const road = dark ? '#22302b' : '#ffffff';
  const water = dark ? '#132029' : '#d6e7f2';
  const pad = 28;
  // 위쪽 이름표에 핀이 가리지 않게 위 여백을 더 둔다
  const padTop = badge ? 62 : pad;
  let pts: Array<{ x: number; y: number }> = [];
  if (w > 0 && pins.length) {
    const lat0 = (pins.reduce((a, p) => a + p.lat, 0) / pins.length) * (Math.PI / 180);
    const kx = Math.cos(lat0);
    const xs = pins.map((p) => p.lng * kx);
    const ys = pins.map((p) => p.lat);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const k = Math.min((w - pad * 2) / Math.max(1e-6, x1 - x0), (height - pad - padTop) / Math.max(1e-6, y1 - y0));
    const ox = (w - (x1 - x0) * k) / 2;
    const oy = pad + (height - pad - padTop - (y1 - y0) * k) / 2;
    pts = pins.map((_, i) => ({ x: ox + (xs[i] - x0) * k, y: height - (oy + (ys[i] - y0) * k) }));
    // 좌표가 다 같으면 가로로 펼친다
    if (pins.length > 1 && x1 - x0 < 1e-6 && y1 - y0 < 1e-6) pts = pts.map((_, i) => ({ x: pad + ((w - pad * 2) * i) / (pts.length - 1), y: (height + padTop - pad) / 2 + (i % 2 ? -16 : 16) }));
    // 겹치는 핀은 서로 밀어 낸다 (몇 번 반복)
    const gap = 26;
    for (let round = 0; round < 6; round++)
      for (let i = 0; i < pts.length; i++)
        for (let j = 0; j < i; j++) {
          const dx = pts[i].x - pts[j].x;
          const dy = pts[i].y - pts[j].y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d >= gap) continue;
          const [ux, uy] = d < 0.5 ? [Math.cos(i * 2.4), Math.sin(i * 2.4)] : [dx / d, dy / d];
          const push = (gap - d) / 2;
          const clampX = (x: number) => Math.max(14, Math.min(w - 14, x));
          const clampY = (y: number) => Math.max(padTop - 14, Math.min(height - 14, y));
          pts[i] = { x: clampX(pts[i].x + ux * push), y: clampY(pts[i].y + uy * push) };
          pts[j] = { x: clampX(pts[j].x - ux * push), y: clampY(pts[j].y - uy * push) };
        }
  }
  const hot = !!focusLeg && selected != null && selected >= 0 && selected < pts.length;
  const hotColor = C.spent;
  const hotBg = dark ? '#0f1216' : '#ffffff';
  const order = pts.map((_, i) => i).filter((i) => i !== selected);
  if (selected != null && selected >= 0 && selected < pts.length) order.push(selected);
  return (
    <View testID={testID} style={{ height, borderRadius: C.radius, overflow: 'hidden', backgroundColor: land, marginBottom: 10 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
          <Rect x={0} y={0} width={w} height={height} fill={land} />
          <Path d={`M0 ${height * 0.8} C ${w * 0.3} ${height * 0.64}, ${w * 0.55} ${height * 0.98}, ${w} ${height * 0.72} L ${w} ${height} L 0 ${height} Z`} fill={water} />
          <Line x1={0} y1={height * 0.3} x2={w} y2={height * 0.18} stroke={road} strokeWidth={6} />
          <Line x1={w * 0.35} y1={0} x2={w * 0.5} y2={height} stroke={road} strokeWidth={5} />
          <Line x1={w * 0.75} y1={0} x2={w * 0.68} y2={height} stroke={road} strokeWidth={4} />
          {line
            ? pts.slice(1).map((p, i) => <Line key={`l${i}`} x1={pts[i].x} y1={pts[i].y} x2={p.x} y2={p.y} stroke={C.accent} strokeWidth={3} strokeLinecap="round" opacity={hot ? 0.35 : 1} />)
            : null}
          {line === 'loop' && pts.length > 2 ? <Line x1={pts[pts.length - 1].x} y1={pts[pts.length - 1].y} x2={pts[0].x} y2={pts[0].y} stroke={C.accent} strokeWidth={2} strokeDasharray="6 5" opacity={hot ? 0.25 : 0.6} /> : null}
          {hot && selected! > 0 && line ? (
            <>
              <Line x1={pts[selected! - 1].x} y1={pts[selected! - 1].y} x2={pts[selected!].x} y2={pts[selected!].y} stroke={hotBg} strokeWidth={11} strokeLinecap="round" />
              <Line testID={testID ? `${testID}-leg` : undefined} x1={pts[selected! - 1].x} y1={pts[selected! - 1].y} x2={pts[selected!].x} y2={pts[selected!].y} stroke={hotColor} strokeWidth={6} strokeLinecap="round" />
            </>
          ) : null}
          {hot ? (
            <>
              <Circle cx={pts[selected!].x} cy={pts[selected!].y} r={30} fill={hotColor} opacity={0.18} />
              <Circle cx={pts[selected!].x} cy={pts[selected!].y} r={23} fill="none" stroke={hotColor} strokeWidth={3} />
            </>
          ) : null}
        </Svg>
      ) : null}
      {order.map((i) => {
        const p = pins[i];
        const at = pts[i];
        if (!at) return null;
        const on = selected === i;
        const size = p.kind === 'center' ? 20 : on ? 34 : 28;
        const size2 = hot && on ? 38 : size;
        const bg = p.kind === 'center' ? C.card : on && hot ? hotColor : p.kind === 'hotel' ? C.ink : on ? C.accent : C.card;
        const fg = p.kind === 'hotel' || (on && hot) ? (on && hot ? '#ffffff' : C.card) : on ? (dark ? '#0f1216' : '#ffffff') : C.accent;
        return (
          <Pressable
            key={`p${i}`}
            onPress={onPress ? () => onPress(i) : undefined}
            disabled={!onPress || p.kind === 'center'}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={p.name ? `${p.label} ${p.name}` : p.label}
            testID={testID ? `${testID}-pin-${i}` : undefined}
            style={{ position: 'absolute', left: at.x - size2 / 2, top: at.y - size2 / 2, width: size2, height: size2, borderRadius: p.kind === 'hotel' ? 8 : size2 / 2, backgroundColor: bg, borderWidth: 2.5, borderColor: p.kind === 'center' ? C.mute : on && hot ? '#ffffff' : C.accent, alignItems: 'center', justifyContent: 'center', opacity: p.dim || (hot && !on && p.kind !== 'hotel' && i !== selected! - 1) ? 0.55 : 1, elevation: on ? 6 : 2, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } }}
          >
            <Text style={{ color: p.kind === 'center' ? C.mute : fg, fontWeight: '900', fontSize: p.kind === 'center' ? 11 : hot && on ? 16 : on ? 14 : 12 }}>{p.label}</Text>
          </Pressable>
        );
      })}
      {badge ? <View style={{ position: 'absolute', left: 8, top: 8, right: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} pointerEvents="none">{badge}</View> : null}
    </View>
  );
}

/** 지도 위 작은 이름표. */
export function MapTag({ text, tone = 'default' }: { text: string; tone?: 'default' | 'review' | 'ok' }) {
  const bg = tone === 'review' ? C.reviewBg : tone === 'ok' ? C.okBg : C.card;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: bg, opacity: 0.95 }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: C.ink }}>{text}</Text>
    </View>
  );
}
