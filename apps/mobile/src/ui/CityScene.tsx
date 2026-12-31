/**
 * 여행지 그림 (GPT 시안의 그림을 옮긴 것): 붉은 해 하나와 여행지에 어울리는 풍경.
 * 도쿄는 시안 그대로(후지산·빌딩·타워), 다른 곳은 산·바다·옛 거리·절·해변·도시 중 하나를 그린다.
 * on='paper': 바탕이 화면 색 (1안). on='hero': 먹색 머리 위 (2안).
 */
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { C, mix } from './theme';
import { sceneKind } from './sceneKind';

const HEIGHTS = [29, 46, 34, 51, 39, 56, 44, 32, 49, 37, 54, 42, 30, 47, 35, 52, 40, 57, 45, 33, 50, 38, 55, 43, 31, 48, 36, 53, 41, 29];
const skyline = HEIGHTS.map((h, i) => `M${i * 13} 146V${145 - h}h12V146z`).join('');
const windows = HEIGHTS.map((h, i) => `M${i * 13 + 3} ${150 - h}h5m-5 5h5`).join('');

/** 박공지붕 집들. */
const HOUSES = [
  [0, 34, 36], [34, 30, 48], [64, 38, 32], [102, 30, 54], [132, 36, 38], [168, 32, 46], [200, 38, 34], [238, 30, 50], [268, 36, 38], [304, 32, 48], [336, 30, 34], [366, 30, 44],
];
const houses = HOUSES.map(([x, w, h]) => `M${x} 146V${146 - h}l${w / 2} -16l${w / 2} 16V146z`).join('');
const houseWindows = HOUSES.map(([x, w, h]) => `M${x + w / 2 - 6} ${156 - h}v6m12 -6v6`).join('');

/** 처마 끝이 올라간 기와집. x는 가운데, w는 처마 너비, y는 처마 높이. */
const eave = (x: number, w: number, y: number, h = 13) => `M${x - w / 2} ${y - 3}Q${x - w / 2 + 9} ${y - 2} ${x - w * 0.27} ${y - h}H${x + w * 0.27}Q${x + w / 2 - 9} ${y - 2} ${x + w / 2} ${y - 3}L${x + w / 2 - 5} ${y + 3}H${x - w / 2 + 5}z`;
const hall = (x: number, w: number, y: number) => `${eave(x, w, y)}M${x - w * 0.36} ${y + 3}H${x + w * 0.36}V146H${x - w * 0.36}z`;
const temple = [hall(34, 84, 116), hall(116, 74, 108), hall(196, 88, 118), hall(360, 88, 114)].join('');
const pagoda = `${eave(288, 74, 112)}${eave(288, 62, 88)}${eave(288, 50, 64, 14)}M268 115h40v31h-40zM271 91h34v14h-34zM274 67h28v14h-28zM286.5 28h3v24h-3z`;

const palm = (x: number, y: number, k: number) =>
  `M${x} ${y}q${8 * k} ${-30 * k} ${3 * k} ${-62 * k}l${5 * k} 0q${7 * k} ${34 * k} ${2 * k} ${62 * k}z` +
  [[-34, 4, -18, -20], [-26, 22, -20, -4], [36, 2, 20, -22], [30, 20, 24, -4], [4, -26, -10, -18]]
    .map(([dx, dy, cx, cy]) => `M${x + 5 * k} ${y - 62 * k}q${cx * k} ${cy * k} ${dx * k} ${dy * k}q${-cx * 0.35 * k} ${-Math.abs(dy) * 0.55 * k} ${-dx * k} ${-dy * k}z`)
    .join('');

export function CityScene({ city, on = 'paper' }: { city?: string; on?: 'paper' | 'hero' }) {
  const hero = on === 'hero';
  const kind = sceneKind(city);
  const sun = C.accent;
  /** 뒤 풍경 · 앞 건물 · 구름 · 땅. */
  const back = hero ? C.onHero : C.line;
  const front = hero ? (C.hero ?? C.ink) : C.dark ? mix(C.mute, C.bg, 0.45) : C.mute;
  const cloud = hero ? C.onHero : C.line;
  const ground = hero ? C.bg : C.line;
  const snow = hero ? '#ffffff' : C.dark ? C.mute : C.card;
  const lit = hero ? C.onHero : C.line;
  const far = hero ? mix(C.onHero, C.hero ?? C.ink, 0.35) : mix(C.line, C.bg, 0.35);
  // 타워와 해가 겹치지 않게: 1안은 해가 가운데·타워가 오른쪽, 2안은 해가 오른쪽·타워가 왼쪽
  const towerX = hero ? 78 : 292;
  const water = kind === 'sea' || kind === 'beach';
  return (
    <View style={{ width: '100%', aspectRatio: 390 / 160 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={`scene-${kind}`}>
      <Svg width="100%" height="100%" viewBox="0 0 390 160">
        <Circle cx={hero ? 288 : 218} cy={hero ? 76 : 54} r={hero ? 66 : 30} fill={sun} />

        {kind === 'tokyo' || kind === 'fuji' ? (
          <>
            <Path d="M0 117Q76 107 145 46L171 46Q230 98 328 113L390 99V160H0" fill={back} />
            <Path d="M109 75L145 46H171L205 74 179 64 181 74 156 60 140 71 144 62Z" fill={snow} />
          </>
        ) : kind === 'alps' ? (
          <>
            <Path d="M0 104L52 66 86 90 130 40 176 92 214 70 262 104 312 62 390 112V160H0z" fill={far} />
            <Path d="M0 126L40 104 96 58 118 78 152 30 206 96 236 84 290 122 340 96 390 120V160H0z" fill={back} />
            <Path d="M152 30L128 62 140 58 148 70 158 56 168 68 178 62zM96 58L76 75 88 73 96 82 104 70 118 78z" fill={snow} />
          </>
        ) : water ? (
          <Path d={kind === 'beach' ? 'M0 118Q50 84 110 104T232 118H0z' : 'M0 118V92Q40 70 92 88T190 118zM300 118Q338 84 390 92V118z'} fill={back} />
        ) : (
          <Path d="M0 116Q64 72 132 96T262 92 390 104V160H0z" fill={back} />
        )}

        <Path d="M0 52h66m-22 6h31M200 30h38m-22 6h31M302 69h88m-22 6h31M78 29h32m-22 6h31" stroke={cloud} strokeWidth={2} strokeLinecap="round" />

        {kind === 'tokyo' || kind === 'city' ? (
          <>
            <Path d={skyline} fill={front} />
            <Path d={windows} stroke={lit} strokeWidth={1} />
          </>
        ) : null}
        {kind === 'tokyo' ? (
          <G x={towerX} y={2} stroke={hero ? C.onHero : C.accent} strokeWidth={3} fill="none">
            <Path d="M0 6v31M-4 33Q-7 98-36 133M4 33Q7 98 36 133M-26 120Q0 93 26 120M-16 94L12 76-6 54M16 94L-12 76 6 54M-8 39H8M-15 74H15M-20 96H20" />
            <Path strokeWidth={6} d="M-14 76H14M-7 42H7" />
          </G>
        ) : null}
        {kind === 'oldtown' ? (
          <>
            <Path d={houses} fill={front} />
            <Path d={`M${hero ? 86 : 300} 146V74l11 -44 11 44V146z`} fill={front} stroke={hero ? C.onHero : undefined} strokeWidth={hero ? 1.5 : 0} />
            <Path d={houseWindows} stroke={lit} strokeWidth={2.5} />
            <Path d={`M${hero ? 97 : 311} 84v12`} stroke={lit} strokeWidth={5} />
          </>
        ) : null}
        {kind === 'temple' ? (
          <>
            <Path d={temple} fill={front} />
            <G x={hero ? -196 : 0}>
              <Path d={pagoda} fill={front} stroke={hero ? C.onHero : C.bg} strokeWidth={1.2} />
            </G>
          </>
        ) : null}

        {water ? (
          <>
            <Rect x={0} y={118} width={390} height={42} fill={hero ? far : mix(C.line, C.mute, 0.18)} />
            <Path d="M14 127h34M96 124h26M150 131h40M226 125h30M300 129h36M356 123h24M60 136h22" stroke={hero ? (C.hero ?? C.ink) : C.bg} strokeWidth={2} strokeLinecap="round" opacity={0.6} />
            {kind === 'sea' ? <Path d={hero ? 'M92 74v40H64zM97 84v30h20zM58 118h64l-9 10H68z' : 'M296 74v40h-28zM301 84v30h20zM262 118h64l-9 10h-45z'} fill={front} stroke={hero ? C.onHero : undefined} strokeWidth={hero ? 1.5 : 0} /> : null}
          </>
        ) : null}

        {/* 앞 땅: 아래 글이 놓이는 바탕과 이어진다 */}
        <Path d="M0 130Q50 115 140 132T390 119V160H0" fill={ground} />
        {kind === 'beach' ? <Path d={hero ? palm(66, 132, 1.35) : `${palm(316, 128, 1.25)}${palm(352, 126, 0.9)}`} fill={hero ? (C.hero ?? C.ink) : front} stroke={hero ? C.onHero : undefined} strokeWidth={hero ? 1.5 : 0} /> : null}
        <Path d="M0 145h27M43 152h27M86 150h27M129 148h27M172 146h27M215 153h27M258 151h27M301 149h27M344 147h27" stroke={front} strokeWidth={1} opacity={0.5} />
      </Svg>
    </View>
  );
}
