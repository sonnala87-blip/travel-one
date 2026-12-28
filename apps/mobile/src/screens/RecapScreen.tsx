/**
 * 여행 돌아보기: 체크 위주 6단계 + 끝 화면. 글은 맨 끝 선택.
 * 1 만족도·좋았던 점·아쉬운 점  2 계획대로 다녔나요  3 일정마다 체크  4 바꾼 이유  5 다음 계획 바람  6 하고 싶은 말(선택)  → 끝: 다음 여행은 이렇게
 * 누를 때마다 바로 저장하고, 닫아도 이어서 한다. '거의 그대로'·'계획 없이'면 3·4를 건너뛴다.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import {
  ADHERENCE_LABEL,
  DISLIKED,
  LIKED,
  PACE_LABEL,
  REASONS,
  RESULT_LABEL,
  WANTS,
  cycleResult,
  describePlanPrefs,
  placeNameOf,
  recapTargets,
  skipsItemSteps,
  type Adherence,
  type Pace,
  type PlanPrefs,
  type RecapItem,
  type RecapMood,
  type TripRecap,
  type TripRecord,
} from '@travel-one/core';
import { useMemories, pickMemoryMedia, type PickedMedia } from '../memories';
import { useRecaps } from '../recaps';
import { useApp } from '../store';
import { useStyle } from '../style/StyleProvider';
import { detailTargets } from '../tripStops';
import { Button, Card, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';
import { RouteMap } from '../ui/RouteMap';
import { CoachSpot } from '../ui/Coach';
import { usePhoto } from '../ui/RefPhoto';
import type { RootStack } from '../navigation';
import { addDays, md, range } from './MyTripsScreen';

const MOODS: Array<[RecapMood, string, string]> = [
  [1, '😞', '별로'],
  [2, '🙁', '아쉬움'],
  [3, '😐', '보통'],
  [4, '🙂', '좋음'],
  [5, '😍', '최고'],
];
const STEPS = 6;

type Go = (name: string, params?: object) => void;

/** 홈 맨 위 '여행 돌아보기' 카드 (여행 끝 다음 날부터 14일). glass: 영상 위 홈. */
export function RecapPrompt({ glass }: { glass?: boolean }) {
  const { due, snooze, dismiss, recapOf } = useRecaps();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const r = due[0];
  if (!r) return null;
  const started = !!recapOf(r.tripId);
  const txt = glass ? { color: '#fff' } : null;
  return (
    <View testID="recap-prompt" style={glass ? { padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' } : [s.card, { backgroundColor: C.tint, borderColor: C.accent }]}>
      <Text style={[s.body, { fontWeight: '800' }, txt]}>🧭 {r.name}, 어땠나요?</Text>
      <Text style={[s.sub, glass && { color: 'rgba(255,255,255,0.9)' }]}>체크 몇 번이면 끝나요. 답해 주시면 다음 여행을 더 잘 짜 드릴게요. 안 해도 기능은 그대로예요.</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' }}>
        <Pressable onPress={() => go('Recap', { id: r.tripId })} accessibilityRole="button" testID="recap-start" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: glass ? '#fff' : C.accent }}>
          <Text style={{ fontWeight: '800', color: glass ? '#111418' : '#fff' }}>{started ? '이어서 하기' : '시작하기'}</Text>
        </Pressable>
        <Pressable onPress={() => snooze(r.tripId)} accessibilityRole="button" testID="recap-later" hitSlop={6} style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
          <Text style={[{ fontWeight: '700', color: C.ink }, txt]}>나중에</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => dismiss(r.tripId)} accessibilityRole="button" testID="recap-never" hitSlop={6}>
          <Text style={[s.sub, glass && { color: 'rgba(255,255,255,0.8)' }]}>그만 보기</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Pick({ label, on, onPress, testID, tone }: { label: string; on: boolean; onPress: () => void; testID?: string; tone?: 'bad' }) {
  const col = tone === 'bad' ? C.spent : C.accent;
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} testID={testID} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1.5, borderColor: on ? col : C.line, backgroundColor: on ? (tone === 'bad' ? C.warnBg : C.tint) : C.card }}>
      <Text style={{ color: on ? col : C.ink, fontWeight: on ? '800' : '600', fontSize: Math.round(14 * C.font) }}>
        {on ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function Header({ r, rec }: { r: TripRecord; rec: TripRecap }) {
  const { preset } = useStyle();
  const { placesOf } = useMemories();
  const photo = usePhoto(preset.top === 'photo' ? r.city : undefined);
  const targets = useMemo(() => {
    if (preset.top !== 'map') return [];
    const snap = placesOf(r.tripId);
    const items = recapTargets(r);
    const out: Array<{ lat: number; lng: number; dashed?: boolean; faded?: boolean }> = [];
    const days = [...new Set(items.map((i) => i.day))];
    for (const d of days) {
      const t = detailTargets(r.final, d, { country: r.country, city: r.city, snap }).filter((x) => !x.flight);
      t.forEach((x) => {
        const k = items.findIndex((i) => i.day === d && placeNameOf(i.title) === x.stop.name);
        const res = rec.items[k]?.result;
        out.push({ lat: x.stop.lat, lng: x.stop.lng, dashed: res === 'changed', faded: res === 'skipped' });
      });
    }
    return out;
  }, [preset.top, r, rec.items, placesOf]);

  if (preset.top === 'map' && targets.length)
    return (
      <View>
        <RouteMap points={targets} height={150} testID="recap-map" />
        <Sub style={{ marginTop: 4 }}>계획 경로 · 점선은 바꾼 곳, 흐린 점은 안 간 곳</Sub>
      </View>
    );
  if (preset.top === 'photo')
    return (
      <View style={{ height: 130, borderRadius: C.radius, overflow: 'hidden', backgroundColor: C.accent, justifyContent: 'flex-end' }}>
        {photo?.url ? <Image source={{ uri: photo.url }} style={{ position: 'absolute', width: '100%', height: '100%' }} resizeMode="cover" /> : null}
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(10,14,22,0.35)' }} />
        <View style={{ padding: 14 }}>
          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 20 }}>{r.name}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.9)' }}>{range(r.startDate, r.days)}</Text>
        </View>
      </View>
    );
  return (
    <View>
      <Text style={[s.big, { fontSize: Math.round(22 * C.font) }]}>{r.name}</Text>
      <Sub>{range(r.startDate, r.days)}</Sub>
    </View>
  );
}

export function RecapScreen() {
  const { params } = useRoute<RouteProp<RootStack, 'Recap'>>();
  const nav = useNavigation();
  const { recordOf, addMemory } = useMemories();
  const { ensure, save, complete, recapOf, planPrefs } = useRecaps();
  const { showToast } = useApp();
  const r = recordOf(params.id);
  const [rec, setRec] = useState<TripRecap | null>(() => (r ? (recapOf(r.tripId) ?? null) : null));
  const [done, setDone] = useState<PlanPrefs | null | undefined>(undefined);
  const [picked, setPicked] = useState<PickedMedia[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (r && !rec) setRec(ensure(r));
  }, [r, rec, ensure]);

  if (!r)
    return (
      <Screen>
        <Card>
          <H>기록이 없어요</H>
          <Sub>지워졌거나 아직 기록되지 않은 여행이에요. 여행 날짜가 지나면 돌아볼 수 있어요.</Sub>
        </Card>
      </Screen>
    );
  if (!rec) return <Screen>{null}</Screen>;

  const items = recapTargets(r);
  const skip = skipsItemSteps(rec);
  const step = Math.min(rec.step ?? 0, STEPS - 1);
  const set = (patch: Partial<TripRecap>) => {
    const n = { ...rec, ...patch };
    setRec(n);
    save(n);
  };
  const go = (d: 1 | -1) => {
    let n = step + d;
    if (skip && (n === 2 || n === 3)) n = d > 0 ? 4 : 1;
    // 4단계(바꾼 이유)는 바꿈·안 감이 있을 때만
    if (n === 3 && !rec.items.some((i) => i.result !== 'done')) n = d > 0 ? 4 : 2;
    set({ step: Math.max(0, Math.min(STEPS - 1, n)) });
  };
  const setItem = (k: number, f: (i: RecapItem) => RecapItem) => set({ items: rec.items.map((x, j) => (j === k ? f(x) : x)) });

  const finish = async () => {
    setBusy(true);
    try {
      let n = rec;
      if (picked.length || rec.note?.trim()) {
        // 후기 사진·글은 추억(Memory)으로도 남긴다 (사진은 이 휴대폰에만)
        await addMemory(r.tripId, rec.note?.trim() ? `여행 돌아보기: ${rec.note.trim()}` : '여행 돌아보기', picked);
        n = { ...rec, photos: picked.map((p) => p.uri.split('/').pop() ?? '') };
      }
      const plan = complete(n, r);
      setDone(plan);
      if (n.mood && n.mood >= 4) askStoreReview();
    } finally {
      setBusy(false);
    }
  };

  if (done !== undefined)
    return (
      <Screen>
        <Card testID="recap-done">
          <Text style={{ fontSize: 34 }}>🎉</Text>
          <H>고마워요! 다음 여행은 이렇게 짜 드릴게요</H>
          {done ? (
            describePlanPrefs(done).map((x) => (
              <Text key={x} style={[s.body, { marginTop: 4 }]}>
                ✓ {x}
              </Text>
            ))
          ) : (
            <Sub>'내 다음 여행 계획에 반영'을 껐어요. 답은 기록으로만 남겨요.</Sub>
          )}
          <Sub style={{ marginTop: 8 }}>여행 계획하기에서 코스를 짤 때 반영돼요. 언제든 '지나간 추억'에서 돌아보기를 다시 고칠 수 있어요.</Sub>
          <View style={{ marginTop: 12 }}>
            <Button title="닫기" onPress={() => nav.goBack()} testID="recap-close" />
          </View>
        </Card>
      </Screen>
    );

  const changedIdx = rec.items.map((x, k) => (x.result !== 'done' ? k : -1)).filter((k) => k >= 0);

  return (
    <Screen>
      <CoachSpot id="recap-progress">
        <View style={{ flexDirection: 'row', gap: 4 }} testID="recap-progress">
          {Array.from({ length: STEPS }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? C.accent : C.soft, opacity: skip && (i === 2 || i === 3) ? 0.35 : 1 }} />
          ))}
        </View>
        <Sub style={{ marginTop: 6 }}>
          {step + 1}/{STEPS} · 누를 때마다 저장돼요. 닫아도 이어서 할 수 있어요.
        </Sub>
      </CoachSpot>

      {step === 0 || step === 2 ? <Header r={r} rec={rec} /> : null}

      {step === 0 ? (
        <Card testID="recap-step-1">
          <H>여행은 어땠나요?</H>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {MOODS.map(([v, e, label]) => (
              <Pressable key={v} onPress={() => set({ mood: v })} accessibilityRole="radio" accessibilityState={{ selected: rec.mood === v }} accessibilityLabel={label} testID={`mood-${v}`} style={{ alignItems: 'center', padding: 6, borderRadius: 12, backgroundColor: rec.mood === v ? C.tint : 'transparent', borderWidth: 2, borderColor: rec.mood === v ? C.accent : 'transparent' }}>
                <Text style={{ fontSize: 32, opacity: rec.mood && rec.mood !== v ? 0.45 : 1 }}>{e}</Text>
                <Text style={[s.sub, { fontWeight: '700' }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[s.label, { marginTop: 14 }]}>좋았던 점</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {LIKED.map((x) => (
              <Pick key={x} label={x} on={rec.liked.includes(x)} onPress={() => set({ liked: toggle(rec.liked, x) })} testID={`liked-${x}`} />
            ))}
          </View>
          <Text style={[s.label, { marginTop: 14 }]}>아쉬운 점</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {DISLIKED.map((x) => (
              <Pick key={x} tone="bad" label={x} on={rec.disliked.includes(x)} onPress={() => set({ disliked: toggle(rec.disliked, x) })} testID={`disliked-${x}`} />
            ))}
          </View>
        </Card>
      ) : null}

      {step === 1 ? (
        <Card testID="recap-step-2">
          <H>앱이 짜 준 동선대로 다녔나요?</H>
          {(Object.keys(ADHERENCE_LABEL) as Adherence[]).map((a) => (
            <Pressable key={a} onPress={() => set({ adherence: a })} accessibilityRole="radio" accessibilityState={{ selected: rec.adherence === a }} testID={`adh-${a}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginTop: 8, borderRadius: C.radiusSm, borderWidth: 1.5, borderColor: rec.adherence === a ? C.accent : C.line, backgroundColor: rec.adherence === a ? C.tint : C.card }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: rec.adherence === a ? C.accent : C.reserve, alignItems: 'center', justifyContent: 'center' }}>{rec.adherence === a ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.accent }} /> : null}</View>
              <Text style={[s.body, { fontWeight: '700' }]}>{ADHERENCE_LABEL[a]}</Text>
            </Pressable>
          ))}
          {skip ? <Sub style={{ marginTop: 8 }}>일정마다 체크하는 단계는 건너뛸게요.</Sub> : null}
        </Card>
      ) : null}

      {step === 2 ? (
        <Card testID="recap-step-3">
          <H>일정마다 체크해 주세요</H>
          <Sub>누를 때마다 다녀옴 → 바꿈 → 안 감. 결제 기록이 있는 곳은 '다녀옴'으로 미리 표시했어요. 틀린 것만 고치면 돼요.</Sub>
          {Array.from({ length: r.days }, (_, d) => {
            const list = items.map((i, k) => ({ i, k })).filter((x) => x.i.day === d);
            if (!list.length) return null;
            return (
              <View key={d} style={{ marginTop: 12 }}>
                <Text style={[s.sub, { fontWeight: '800', color: C.ink }]}>
                  {d + 1}일차 · {md(addDays(r.startDate, d))}
                </Text>
                {list.map(({ i, k }) => {
                  const it = rec.items[k];
                  if (!it) return null;
                  const col = it.result === 'done' ? C.free : it.result === 'changed' ? C.scheduled : C.spent;
                  return (
                    <Pressable key={k} onPress={() => setItem(k, cycleResult)} accessibilityRole="button" accessibilityLabel={`${i.title} ${RESULT_LABEL[it.result]}`} testID={`item-${k}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
                      <Text style={[s.sub, s.num, { width: 44 }]}>{i.time ?? '–'}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.body, { fontWeight: '700' }, it.result === 'skipped' && { textDecorationLine: 'line-through', color: C.mute }]} numberOfLines={1}>
                          {i.title}
                        </Text>
                        {it.prefilled === 'payment' ? <Sub>💳 결제 기록 있음</Sub> : null}
                      </View>
                      <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: col }}>
                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{RESULT_LABEL[it.result]}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            );
          })}
        </Card>
      ) : null}

      {step === 3 ? (
        <Card testID="recap-step-4">
          <H>왜 바꾸셨어요?</H>
          <Sub>여러 개 골라도 돼요. '바꿈'은 대신 간 곳도 적어 주시면 다음 추천에 써요.</Sub>
          {changedIdx.map((k) => {
            const i = items[k];
            const it = rec.items[k];
            return (
              <View key={k} style={{ marginTop: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.line }} testID={`why-${k}`}>
                <Text style={[s.body, { fontWeight: '800' }]}>
                  {i.title} · <Text style={{ color: it.result === 'changed' ? C.scheduled : C.spent }}>{RESULT_LABEL[it.result]}</Text>
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {REASONS.map((x) => (
                    <Pick key={x} label={x} on={it.reasons.includes(x)} onPress={() => setItem(k, (o) => ({ ...o, reasons: toggle(o.reasons, x) }))} testID={`reason-${k}-${x}`} />
                  ))}
                </View>
                {it.result === 'changed' ? (
                  <View style={{ marginTop: 8 }}>
                    <Pressable onPress={() => setOpen(open === `r${k}` ? null : `r${k}`)} accessibilityRole="button">
                      <Text style={{ color: C.accent, fontWeight: '700' }}>{it.replacedWith?.title ? `대신 간 곳: ${it.replacedWith.title} (고치기)` : '＋ 대신 간 곳 적기'}</Text>
                    </Pressable>
                    {open === `r${k}` ? (
                      <ReplacedInput r={r} day={i.day} value={it.replacedWith?.title ?? ''} onChange={(title, txId) => setItem(k, (o) => ({ ...o, replacedWith: title ? { title, ...(txId ? { txId } : {}) } : undefined }))} />
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}

      {step === 4 ? (
        <Card testID="recap-step-5">
          <H>다음 여행은 어떻게 짤까요?</H>
          <Text style={s.label}>여행 속도</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {([-2, -1, 0, 1, 2] as Pace[]).map((p) => (
              <Pressable key={p} onPress={() => set({ pace: p })} accessibilityRole="radio" accessibilityState={{ selected: rec.pace === p }} testID={`pace-${p}`} style={{ flex: 1, paddingVertical: 10, borderRadius: C.radiusSm, alignItems: 'center', borderWidth: 1.5, borderColor: rec.pace === p ? C.accent : C.line, backgroundColor: rec.pace === p ? C.tint : C.card }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: rec.pace === p ? C.accent : C.ink, textAlign: 'center' }}>{PACE_LABEL[p]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[s.label, { marginTop: 14 }]}>바라는 것</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {WANTS.map((x) => (
              <Pick key={x} label={x} on={rec.wants.includes(x)} onPress={() => set({ wants: toggle(rec.wants, x) })} testID={`want-${x}`} />
            ))}
          </View>
          <View style={{ marginTop: 10 }}>
            <Toggle label="내 다음 여행 계획에 반영" hint="여행 계획하기가 코스를 짤 때 이 답을 써요." value={rec.applyToMyPlans} onChange={(v) => set({ applyToMyPlans: v })} />
            <Toggle label="익명으로 경로 추천 개선에 쓰기" hint="장소·분류·시간대와 바꾼 이유만 이름 없이 모아요. 금액·메모·후기 글·사진은 보내지 않아요." value={rec.shareAnonymous} onChange={(v) => set({ shareAnonymous: v })} />
          </View>
          {planPrefs ? <Sub style={{ marginTop: 6 }}>지금 내 계획 설정: {describePlanPrefs(planPrefs).slice(0, 3).join(' · ')}</Sub> : null}
        </Card>
      ) : null}

      {step === 5 ? (
        <Card testID="recap-step-6">
          <H>하고 싶은 말 (선택)</H>
          <Sub>후기 글과 사진 3장까지. 사진은 이 휴대폰에만 두고 추억·갤러리에도 같이 남겨요.</Sub>
          <TextInput value={rec.note ?? ''} onChangeText={(t) => set({ note: t })} multiline placeholder="좋았던 곳, 다음엔 이렇게 했으면 하는 점…" placeholderTextColor={C.placeholder} style={[s.input, { minHeight: 110, textAlignVertical: 'top', paddingTop: 10, marginTop: 10 }]} testID="recap-note" />
          <Row style={{ gap: 8, marginTop: 10, justifyContent: 'flex-start' }}>
            {picked.map((p, i) => (
              <Pressable key={p.uri} onPress={() => setPicked((x) => x.filter((_, j) => j !== i))} accessibilityLabel="사진 빼기">
                <Image source={{ uri: p.uri }} style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: C.soft }} />
              </Pressable>
            ))}
            {picked.length < 3 ? (
              <Pressable
                onPress={async () => {
                  try {
                    const list = await pickMemoryMedia();
                    setPicked((x) => [...x, ...list.filter((m) => m.kind === 'image')].slice(0, 3));
                  } catch (e) {
                    showToast({ text: (e as Error).message });
                  }
                }}
                accessibilityRole="button"
                testID="recap-photo"
                style={{ width: 64, height: 64, borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ fontSize: 22, color: C.mute }}>＋</Text>
              </Pressable>
            ) : null}
          </Row>
        </Card>
      ) : null}

      <Row style={{ gap: 8 }}>
        {step > 0 ? (
          <View style={{ flex: 1 }}>
            <Button kind="secondary" title="이전" onPress={() => go(-1)} testID="recap-prev" />
          </View>
        ) : null}
        <View style={{ flex: 2 }}>
          {step < STEPS - 1 ? (
            <Button title={step === 0 && !rec.mood ? '건너뛰고 다음' : '다음'} onPress={() => go(1)} testID="recap-next" />
          ) : (
            <Button title={busy ? '저장하는 중…' : rec.note?.trim() || picked.length ? '끝내기' : '건너뛰고 끝내기'} onPress={finish} disabled={busy} testID="recap-finish" />
          )}
        </View>
      </Row>
    </Screen>
  );
}

/** 대신 간 곳: 그날 결제 기록에서 고르거나 직접 입력. */
function ReplacedInput({ r, day, value, onChange }: { r: TripRecord; day: number; value: string; onChange: (title: string, txId?: string) => void }) {
  const { ledgerOf } = useApp();
  const [text, setText] = useState(value);
  const l = ledgerOf(r.tripId);
  const dayIso = addDays(r.startDate, day);
  const sugg = l ? l.list({}).filter((t) => l.dateOf(t).slice(0, 10) === dayIso).slice(0, 6) : [];
  return (
    <View style={{ marginTop: 6, gap: 6 }}>
      {sugg.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {sugg.map((t) => (
            <Pick key={t.transactionId} label={`💳 ${l!.merchantOf(t)}`} on={value === l!.merchantOf(t)} onPress={() => (setText(l!.merchantOf(t)), onChange(l!.merchantOf(t), t.transactionId))} />
          ))}
        </View>
      ) : null}
      <TextInput value={text} onChangeText={setText} onEndEditing={() => onChange(text.trim())} onBlur={() => onChange(text.trim())} placeholder="직접 입력 (예: 근처 카페)" placeholderTextColor={C.placeholder} style={s.input} testID="replaced-input" />
    </View>
  );
}

/** 만족한 사람에게만, 보상 없이 스토어 별점 창 (구글 플레이는 보상 대가 별점 금지). */
async function askStoreReview() {
  try {
    const SR = await import('expo-store-review');
    if (await SR.isAvailableAsync()) await SR.requestReview();
  } catch {
    /* 웹·지원 안 하는 기기 */
  }
}
