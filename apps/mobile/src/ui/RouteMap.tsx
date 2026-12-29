/** 간단한 동선 지도: 장소를 순서대로 번호 핀으로 잇는다. 바꾼 구간은 점선, 안 간 곳은 흐리게. */
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { PinMap } from './PinMap';
import { C } from './theme';

export interface MapPoint {
  lat: number;
  lng: number;
  /** 이 점까지 오는 구간을 점선으로. */
  dashed?: boolean;
  /** 이 점을 흐리게 (안 간 곳). */
  faded?: boolean;
}

export function RouteMap({ points, height = 180, current, testID }: { points: MapPoint[]; height?: number; current?: number; testID?: string }) {
  return <PinMap testID={testID} height={height} line selected={current ?? null} pins={points.map((p, i) => ({ lat: p.lat, lng: p.lng, label: String(i + 1), dashed: p.dashed, dim: p.faded }))} />;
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
