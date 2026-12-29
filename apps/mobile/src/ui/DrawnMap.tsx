/**
 * 그림 지도: 장소 좌표를 상자에 맞춰 번호 핀으로 그리고, 핀을 누르면 onPress(i).
 * 앱에서는 실제 Google 지도(PinMap.tsx)를 쓰고, 이것은 웹 미리보기와 지도를 못 불러왔을 때(인터넷 없음 등)만 쓴다.
 * 지도 타일 없이 물줄기·큰길 배경 위에 그린다. 경도는 위도에 맞춰 줄여 모양이 실제와 같다.
 * line: 핀을 순서대로 잇는다 (코스 경로). 'loop'면 마지막 핀에서 첫 핀(호텔)으로 돌아오는 선도.
 * focusLeg: 고른 핀이 있으면 앞 핀 → 고른 핀 구간을 굵은 강조색으로, 나머지 경로는 옅게, 고른 핀 둘레에 고리를 그린다.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';
import { C } from './theme';
import { plain } from './kit';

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
  /** 앞 핀에서 이 핀까지 오는 선을 점선으로. */
  dashed?: boolean;
}

export interface PinMapProps {
  pins: Pin[];
  height?: number;
  line?: boolean | 'loop';
  selected?: number | null;
  onPress?: (i: number) => void;
  badge?: React.ReactNode;
  testID?: string;
  focusLeg?: boolean;
  /** 화면을 꽉 채우는 지도 (모서리·아래 여백 없음). */
  full?: boolean;
  /** full일 때 위에 겹치는 것들의 높이 (핀이 가려지지 않게). */
  inset?: { top?: number; bottom?: number };
}

export function DrawnMap({ pins, height = 210, line, selected, onPress, badge, testID, focusLeg, full, inset }: PinMapProps) {
  const [w, setW] = React.useState(0);
  const dark = C.dark;
  const land = dark ? '#211c16' : '#eee9df';
  const road = dark ? '#332b22' : '#ffffff';
  const water = dark ? '#1b2226' : '#dfe3e2';
  const pad = 28;
  // 위쪽 이름표에 핀이 가리지 않게 위 여백을 더 둔다
  const padTop = inset?.top ?? (badge ? 62 : pad);
  const padBottom = inset?.bottom ?? pad;
  let pts: Array<{ x: number; y: number }> = [];
  if (w > 0 && pins.length) {
    const lat0 = (pins.reduce((a, p) => a + p.lat, 0) / pins.length) * (Math.PI / 180);
    const kx = Math.cos(lat0);
    const xs = pins.map((p) => p.lng * kx);
    const ys = pins.map((p) => p.lat);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const k = Math.min((w - pad * 2) / Math.max(1e-6, x1 - x0), (height - padBottom - padTop) / Math.max(1e-6, y1 - y0));
    const ox = (w - (x1 - x0) * k) / 2;
    const oy = padBottom + (height - padBottom - padTop - (y1 - y0) * k) / 2;
    pts = pins.map((_, i) => ({ x: ox + (xs[i] - x0) * k, y: height - (oy + (ys[i] - y0) * k) }));
    // 좌표가 다 같으면 가로로 펼친다
    if (pins.length > 1 && x1 - x0 < 1e-6 && y1 - y0 < 1e-6) pts = pts.map((_, i) => ({ x: pad + ((w - pad * 2) * i) / (pts.length - 1), y: (height + padTop - padBottom) / 2 + (i % 2 ? -16 : 16) }));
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
          const clampY = (y: number) => Math.max(padTop - 14, Math.min(height - padBottom + 14, y));
          pts[i] = { x: clampX(pts[i].x + ux * push), y: clampY(pts[i].y + uy * push) };
          pts[j] = { x: clampX(pts[j].x - ux * push), y: clampY(pts[j].y - uy * push) };
        }
  }
  const hot = !!focusLeg && selected != null && selected >= 0 && selected < pts.length;
  const hotColor = C.accent;
  const pathColor = C.ink;
  const hotBg = dark ? '#0f1216' : '#ffffff';
  const order = pts.map((_, i) => i).filter((i) => i !== selected);
  if (selected != null && selected >= 0 && selected < pts.length) order.push(selected);
  return (
    <View testID={testID} style={{ height, borderRadius: full ? 0 : C.radius, overflow: 'hidden', backgroundColor: land, marginBottom: full ? 0 : 10 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
          <Rect x={0} y={0} width={w} height={height} fill={land} />
          <Path d={`M0 ${height * 0.8} C ${w * 0.3} ${height * 0.64}, ${w * 0.55} ${height * 0.98}, ${w} ${height * 0.72} L ${w} ${height} L 0 ${height} Z`} fill={water} />
          <Line x1={0} y1={height * 0.3} x2={w} y2={height * 0.18} stroke={road} strokeWidth={6} />
          <Line x1={w * 0.35} y1={0} x2={w * 0.5} y2={height} stroke={road} strokeWidth={5} />
          <Line x1={w * 0.75} y1={0} x2={w * 0.68} y2={height} stroke={road} strokeWidth={4} />
          {line
            ? pts.slice(1).map((p, i) => <Line key={`l${i}`} x1={pts[i].x} y1={pts[i].y} x2={p.x} y2={p.y} stroke={pathColor} strokeWidth={2.5} strokeDasharray={pins[i + 1]?.dashed ? '6 5' : undefined} strokeLinecap="round" opacity={pins[i + 1]?.dim ? 0.3 : 0.6} />)
            : null}
          {line === 'loop' && pts.length > 2 ? <Line x1={pts[pts.length - 1].x} y1={pts[pts.length - 1].y} x2={pts[0].x} y2={pts[0].y} stroke={pathColor} strokeWidth={2} strokeDasharray="6 5" opacity={0.3} /> : null}
          {hot && selected! > 0 && line ? (
            <>
              <Line x1={pts[selected! - 1].x} y1={pts[selected! - 1].y} x2={pts[selected!].x} y2={pts[selected!].y} stroke={hotBg} strokeWidth={8} strokeLinecap="round" />
              <Line testID={testID ? `${testID}-leg` : undefined} x1={pts[selected! - 1].x} y1={pts[selected! - 1].y} x2={pts[selected!].x} y2={pts[selected!].y} stroke={hotColor} strokeWidth={4} strokeLinecap="round" />
            </>
          ) : null}
        </Svg>
      ) : null}
      {order.map((i) => {
        const p = pins[i];
        const at = pts[i];
        if (!at) return null;
        const on = selected === i;
        const size = p.kind === 'center' ? 22 : on ? 38 : 28;
        const wide = p.kind === 'hotel' ? 42 : size;
        const bg = p.kind === 'center' ? C.card : on ? C.accent : C.ink;
        const fg = p.kind === 'center' ? C.mute : on ? C.onAccent : C.card;
        return (
          <Pressable
            key={`p${i}`}
            onPress={onPress ? () => onPress(i) : undefined}
            disabled={!onPress || p.kind === 'center'}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={p.name ? `${p.label} ${p.name}` : p.label}
            testID={testID ? `${testID}-pin-${i}` : undefined}
            style={{ position: 'absolute', left: at.x - wide / 2, top: at.y - size / 2, width: wide, height: size, borderRadius: p.kind === 'hotel' ? 9 : size / 2, backgroundColor: bg, borderWidth: 2.5, borderColor: p.kind === 'center' ? C.mute : dark ? C.bg : '#ffffff', alignItems: 'center', justifyContent: 'center', opacity: p.dim ? 0.5 : 1, boxShadow: '0px 1px 4px rgba(0,0,0,0.3)' }}
          >
            <Text style={{ color: fg, fontWeight: '800', fontSize: p.kind === 'center' ? 11 : on ? 17 : 13 }}>{p.kind === 'hotel' ? '숙소' : p.label}</Text>
          </Pressable>
        );
      })}
      {badge ? <View style={{ position: 'absolute', left: 8, top: 8, right: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} pointerEvents="none">{badge}</View> : null}
    </View>
  );
}

/** 지도 위 작은 이름표. */
export function MapTag({ text, tone = 'default' }: { text: string; tone?: 'default' | 'review' | 'ok' }) {
  const bg = tone === 'review' ? C.reviewBg : C.card;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: bg, opacity: 0.95 }}>
      <Text style={{ fontSize: Math.round(12 * C.font), fontWeight: '600', color: C.ink }}>{plain(text)}</Text>
    </View>
  );
}
