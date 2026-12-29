/**
 * 항공·호텔·코스 목록 위 카테고리 칸: 전체 · 저가형 · 균형형 · 고급형 + 정렬(기준과 오름·내림차순).
 */
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { TIER_EMOJI, TIER_LABEL, TIERS, type PlanTier, type SortDir, type SortKey, type Tiered } from '@travel-one/core';
import { C } from './theme';
import { em, s } from './kit';

export interface TierState {
  tier: PlanTier | 'all';
  key: SortKey;
  dir: SortDir;
}

export const TIER_START: TierState = { tier: 'all', key: 'rec', dir: 'asc' };

/** 정렬 기준 이름 (목록마다 다름). */
export type SortLabels = Record<SortKey, string>;

/** ⓘ를 누르면 나오는 등급 기준 (planTiers.ts와 같은 비율). */
const HELP: Record<'flight' | 'hotel' | 'course', string> = {
  flight: '가격 70% · 출발 시간대 15% · 직항 10% · 비행시간 5%를 함께 봐요. 이 목록 안에서 비교해 싼 쪽 ⅓은 저가형, 가운데는 균형형, 편하고 비싼 쪽은 고급형이에요.',
  hotel: '가격 60% · 성급 15% · 시내 중심까지 거리 15% · 평점 10%를 함께 봐요. 이 목록 안에서 비교해 ⅓씩 저가형·균형형·고급형으로 나눠요.',
  course: '1인 현지 경비 60% · 택시 이동 비율 20% · 하루 장소 수(여유) 20%를 함께 봐요. 균형형은 돈과 편함을 고르게 맞춘 코스예요.',
};

export function TierBar<T>({ list, state, onChange, labels, testID, kind }: { list: Array<Tiered<T>>; state: TierState; onChange: (s: TierState) => void; labels: SortLabels; testID: string; kind?: 'flight' | 'hotel' | 'course' }) {
  const [help, setHelp] = React.useState(false);
  const count = (t: PlanTier) => list.filter((x) => x.tier === t).length;
  const keys: SortKey[] = ['rec', 'price', 'time', 'extra'];
  const dirWord = state.key === 'rec' ? (state.dir === 'asc' ? '추천 높은 순' : '추천 낮은 순') : state.dir === 'asc' ? '오름차순 ↑' : '내림차순 ↓';
  return (
    <View style={{ marginBottom: 10, gap: 8 }} testID={testID}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Seg label={`전체 ${list.length}`} on={state.tier === 'all'} onPress={() => onChange({ ...state, tier: 'all' })} testID={`${testID}-all`} />
        {TIERS.map((t) => (
          <Seg key={t} label={`${em(TIER_EMOJI[t])}${TIER_LABEL[t]} ${count(t)}`} on={state.tier === t} disabled={!count(t)} onPress={() => onChange({ ...state, tier: t })} testID={`${testID}-${t}`} />
        ))}
        {kind ? (
          <Pressable onPress={() => setHelp((v) => !v)} accessibilityRole="button" accessibilityLabel="등급 기준 보기" hitSlop={8} testID={`${testID}-help`} style={{ width: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: help ? C.accent : C.line }}>
            <Text style={{ fontWeight: '800', color: help ? C.accent : C.mute }}>ⓘ</Text>
          </Pressable>
        ) : null}
      </View>
      {kind && help ? <Text style={[s.sub, { backgroundColor: C.soft, padding: 10, borderRadius: 10 }]}>{HELP[kind]}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} style={{ flex: 1 }}>
          {keys.map((k) => (
            <Pressable
              key={k}
              onPress={() => onChange({ ...state, key: k, dir: k === state.key ? state.dir : 'asc' })}
              accessibilityRole="button"
              accessibilityState={{ selected: state.key === k }}
              testID={`${testID}-sort-${k}`}
              style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: state.key === k ? C.accent : C.line, backgroundColor: state.key === k ? C.tint : 'transparent' }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: state.key === k ? C.accent : C.mute }}>{labels[k]}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable
          onPress={() => onChange({ ...state, dir: state.dir === 'asc' ? 'desc' : 'asc' })}
          accessibilityRole="button"
          accessibilityLabel={state.dir === 'asc' ? '내림차순으로 바꾸기' : '오름차순으로 바꾸기'}
          testID={`${testID}-dir`}
          style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: C.soft }}
        >
          <Text style={{ fontSize: 12, fontWeight: '800', color: C.ink }}>{dirWord}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Seg({ label, on, onPress, disabled, testID }: { label: string; on: boolean; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
      testID={testID}
      style={{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent : C.card, opacity: disabled ? 0.4 : 1 }}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit style={[s.sub, { fontWeight: '800', color: on ? C.onSel : C.ink }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** 카드 위에 붙이는 등급 표시. */
export function TierTag({ t }: { t: Pick<Tiered<unknown>, 'tier' | 'reasons'> }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
      <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: t.tier === 'budget' ? C.okBg : t.tier === 'premium' ? C.reviewBg : C.soft }}>
        <Text style={{ fontSize: 11, fontWeight: '800', color: C.ink }}>
          {em(TIER_EMOJI[t.tier])}{TIER_LABEL[t.tier]}
        </Text>
      </View>
      <Text style={[s.sub, { fontSize: 11, flex: 1 }]} numberOfLines={1}>
        {t.reasons.join(' · ')}
      </Text>
    </View>
  );
}

/** 지금 정렬을 한 줄로 (예: '가격 오름차순'). */
export function sortWord(state: TierState, labels: SortLabels) {
  if (state.key === 'rec') return state.dir === 'asc' ? '추천순' : '추천 역순';
  return `${labels[state.key]} ${state.dir === 'asc' ? '오름차순' : '내림차순'}`;
}
