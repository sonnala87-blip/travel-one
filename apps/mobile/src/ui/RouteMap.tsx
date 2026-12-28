/**
 * 간단한 동선 지도: 장소 좌표를 상자에 맞춰 번호 점과 선으로 그린다 (지도 타일 없이).
 * changed가 있는 구간은 점선 (여행 돌아보기에서 바꾼 구간).
 */
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { C } from './theme';

export interface MapPoint {
  lat: number;
  lng: number;
  /** 이 점까지 오는 구간을 점선으로. */
  dashed?: boolean;
  /** 이 점을 흐리게 (안 간 곳). */
  faded?: boolean;
  /** 이 점까지 다녀왔으면 채움. */
  done?: boolean;
}

export function RouteMap({ points, height = 180, current = -1, testID }: { points: MapPoint[]; height?: number; current?: number; testID?: string }) {
  const [w, setW] = React.useState(0);
  const dark = C.dark;
  const land = dark ? '#16201d' : '#e6efe9';
  const road = dark ? '#22302b' : '#ffffff';
  const water = dark ? '#132029' : '#d6e7f2';
  const pad = 26;
  let pts: Array<{ x: number; y: number } & MapPoint> = [];
  if (w > 0 && points.length) {
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    const [a, b] = [Math.min(...lats), Math.max(...lats)];
    const [c, d] = [Math.min(...lngs), Math.max(...lngs)];
    const sx = (w - pad * 2) / Math.max(1e-6, d - c);
    const sy = (height - pad * 2) / Math.max(1e-6, b - a);
    const k = Math.min(sx, sy);
    const ox = (w - (d - c) * k) / 2;
    const oy = (height - (b - a) * k) / 2;
    pts = points.map((p) => ({ ...p, x: ox + (p.lng - c) * k, y: height - (oy + (p.lat - a) * k) }));
    // 좌표가 다 같으면 가로로 펼친다
    if (points.length > 1 && b - a < 1e-6 && d - c < 1e-6) pts = pts.map((p, i) => ({ ...p, x: pad + ((w - pad * 2) * i) / (pts.length - 1), y: height / 2 + (i % 2 ? -16 : 16) }));
  }
  return (
    <View testID={testID} style={{ height, borderRadius: C.radius, overflow: 'hidden', backgroundColor: land }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={height}>
          <Rect x={0} y={0} width={w} height={height} fill={land} />
          {/* 배경: 물줄기와 큰길 몇 개 */}
          <Path d={`M0 ${height * 0.78} C ${w * 0.3} ${height * 0.62}, ${w * 0.55} ${height * 0.98}, ${w} ${height * 0.7} L ${w} ${height} L 0 ${height} Z`} fill={water} />
          <Line x1={0} y1={height * 0.3} x2={w} y2={height * 0.18} stroke={road} strokeWidth={6} />
          <Line x1={w * 0.35} y1={0} x2={w * 0.5} y2={height} stroke={road} strokeWidth={5} />
          <Line x1={w * 0.75} y1={0} x2={w * 0.68} y2={height} stroke={road} strokeWidth={4} />
          {pts.slice(1).map((p, i) => (
            <Line key={`l${i}`} x1={pts[i].x} y1={pts[i].y} x2={p.x} y2={p.y} stroke={C.accent} strokeWidth={3} strokeDasharray={p.dashed ? '6 5' : undefined} opacity={p.faded ? 0.4 : 1} />
          ))}
          {pts.map((p, i) => {
            const on = i === current || p.done;
            return (
              <React.Fragment key={`p${i}`}>
                <Circle cx={p.x} cy={p.y} r={11} fill={on ? C.accent : C.card} stroke={C.accent} strokeWidth={2.5} opacity={p.faded ? 0.45 : 1} />
                <SvgText x={p.x} y={p.y + 4} fontSize={11} fontWeight="bold" fontFamily="sans-serif" fill={on ? (dark ? '#0f1216' : '#ffffff') : C.accent} textAnchor="middle">
                  {String(i + 1)}
                </SvgText>
              </React.Fragment>
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

/** 도넛: 몫마다 색을 칠한 고리. */
export function Donut({ parts, size = 112, stroke = 16, children }: { parts: Array<{ value: number; color: string }>; size?: number; stroke?: number; children?: React.ReactNode }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0) || 1;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  let acc = 0;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.soft} strokeWidth={stroke} fill="none" />
        {parts.map((p, i) => {
          const len = (Math.max(0, p.value) / total) * circ;
          const el = <Circle key={i} cx={size / 2} cy={size / 2} r={r} stroke={p.color} strokeWidth={stroke} fill="none" strokeDasharray={`${len} ${circ - len}`} strokeDashoffset={-acc} />;
          acc += len;
          return el;
        })}
      </Svg>
      {children}
    </View>
  );
}
