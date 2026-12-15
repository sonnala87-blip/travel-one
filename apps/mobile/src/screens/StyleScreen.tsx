/**
 * 화면 스타일: 화면 모드(밝게/어둡게/자동) · 기본 스타일 4개 · 나만의 프리셋 · 직접 꾸미기(10개 항목) · 그 밖의 설정.
 * 첫 실행 때는 StylePickScreen으로 기본 스타일 4개 중 하나를 고른다.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { LAYOUTS } from '../style/layouts';
import { useStyle } from '../style/StyleProvider';
import { ALL_WIDGETS, BUILTIN, MODE_LABEL, OPTION_LABEL, WIDGETS, type ModeSetting, type StylePreset, type WidgetId } from '../style/presets';
import { C, CARDS, FONTS, PALETTES, paletteOf } from '../ui/theme';
import { LookBuilder } from './LookBuilder';
import { Button, Card, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { CoachSpot } from '../ui/Coach';
import { DragList } from '../ui/DragList';

/** 기본 스타일 작은 그림 (색·위쪽 모양). */
function Thumb({ p, dark, w = 96 }: { p: StylePreset; dark: boolean; w?: number }) {
  const sw = paletteOf(p.palette, dark);
  const a = sw.acc;
  const h = Math.round(w * 0.72);
  const r = { square: 2, small: 4, round: 6, soft: 7, pill: 9 }[p.radius] ?? 6;
  const card = p.card === 'tinted' ? mixHex(sw.card, sw.acc, 0.14) : p.card === 'outline' ? sw.bg : sw.card;
  const border = p.card === 'outline' || p.card === 'brutal' ? { borderWidth: 1, borderColor: sw.ink } : p.card === 'edge' ? { borderLeftWidth: 3, borderLeftColor: a } : null;
  return (
    <View style={{ width: w, height: h, borderRadius: 10, overflow: 'hidden', backgroundColor: sw.bg, padding: 5, gap: 4, borderWidth: 1, borderColor: sw.line }}>
      {p.top === 'photo' ? (
        <View style={{ height: h * 0.3, borderRadius: r, backgroundColor: a, opacity: 0.85 }} />
      ) : p.top === 'band' ? (
        <View style={{ height: h * 0.22, margin: -5, marginBottom: 0, backgroundColor: a }} />
      ) : p.top === 'map' ? (
        <View style={{ height: h * 0.3, borderRadius: r, backgroundColor: sw.soft, justifyContent: 'center' }}>
          <View style={{ height: 2, marginHorizontal: 8, backgroundColor: a, transform: [{ rotate: '-8deg' }] }} />
        </View>
      ) : p.top === 'greet' ? (
        <View style={{ gap: 2, marginTop: 2 }}>
          <View style={{ height: 6, width: '70%', borderRadius: 3, backgroundColor: sw.ink }} />
          <View style={{ height: 6, width: '50%', borderRadius: 3, backgroundColor: sw.ink }} />
        </View>
      ) : (
        <View style={{ height: 6, width: '55%', borderRadius: 3, backgroundColor: sw.ink, marginTop: 2, alignSelf: p.top === 'center' ? 'center' : 'flex-start' }} />
      )}
      <View style={[{ flex: 1, borderRadius: r, backgroundColor: p.budget === 'solid' || p.budget === 'gradient' ? a : card, padding: 4, justifyContent: 'space-between' }, border]}>
        <View style={{ height: 6, width: '70%', borderRadius: 3, backgroundColor: p.budget === 'solid' || p.budget === 'gradient' ? sw.on : sw.ink }} />
        <View style={{ height: 4, borderRadius: 2, backgroundColor: p.budget === 'solid' || p.budget === 'gradient' ? sw.on : a }} />
      </View>
      {p.layout === 'bento' ? (
        <View style={{ flexDirection: 'row', gap: 4, height: h * 0.18 }}>
          <View style={[{ flex: 1, borderRadius: r, backgroundColor: card }, border]} />
          <View style={[{ flex: 1, borderRadius: r, backgroundColor: p.card === 'tinted' ? mixHex(sw.card, sw.acc2, 0.2) : card }, border]} />
        </View>
      ) : (
        <View style={[{ height: h * 0.18, borderRadius: r, backgroundColor: card }, border]} />
      )}
    </View>
  );
}

const mixHex = (x: string, y: string, t: number) => {
  const h = (v: string) => parseInt(v.slice(1, 7), 16);
  const [a, b] = [h(x), h(y)];
  return `#${[16, 8, 0].map((sh) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t).toString(16).padStart(2, '0')).join('')}`;
};

const DESC: Record<string, string> = {
  sand: '주아 글씨와 모래 베이지, 탑승권 카드로 포근하게',
  clean: '숫자가 크고 칸이 나뉘어 한눈에 봐요',
  mood: '여행지 사진과 탑승권으로 설레게',
  guide: '오늘 동선 지도와 시간표 위주',
};

/** 첫 실행: 기본 스타일 고르기 (내비게이션 밖에서 보인다). */
export function StylePickScreen() {
  const st = useStyle();
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState(st.activeId);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 28, paddingBottom: insets.bottom + 28, gap: 14 }}>
      <Text style={[s.big, { fontSize: 26 }]}>어떤 화면이 편하세요?</Text>
      <Sub>보기 편한 스타일을 골라 주세요. 나중에 오른쪽 위 내 메뉴 → 화면 스타일 → 직접 꾸미기에서 글씨체·색·카드·탭 등 10가지를 골라 나만의 프리셋을 만들 수 있어요.</Sub>
      {BUILTIN.map((p) => (
        <Pressable key={p.id} onPress={() => setSel(p.id)} accessibilityRole="radio" accessibilityState={{ selected: sel === p.id }} testID={`pick-${p.id}`} style={[s.card, { flexDirection: 'row', gap: 14, alignItems: 'center', borderWidth: 2, borderColor: sel === p.id ? C.accent : C.line }]}>
          <Thumb p={p} dark={st.dark} w={104} />
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontWeight: '800', fontSize: 18 }]}>{p.name}</Text>
            <Sub>{DESC[p.id]}</Sub>
            <Sub style={{ marginTop: 4 }}>
              {FONTS[p.font].name.split(' ')[0]} · {PALETTES[p.palette].name} · {CARDS[p.card]}
            </Sub>
          </View>
        </Pressable>
      ))}
      <Card>
        <Text style={[s.body, { fontWeight: '700' }]}>화면 모드</Text>
        <Sub>어떤 스타일이든 어둡게 볼 수 있어요.</Sub>
        <ModePicker />
      </Card>
      <Button
        title="이 스타일로 시작하기"
        onPress={() => {
          if (sel !== st.activeId) st.select(sel);
          st.markPicked();
        }}
        testID="pick-done"
      />
    </ScrollView>
  );
}

function ModePicker() {
  const st = useStyle();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
      {(Object.keys(MODE_LABEL) as ModeSetting[]).map((m) => (
        <Choice key={m} label={MODE_LABEL[m]} on={st.mode === m} onPress={() => st.setMode(m)} testID={`mode-${m}`} />
      ))}
    </View>
  );
}

function Choice({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={testID} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1.5, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.tint : C.card }}>
      <Text style={{ fontWeight: on ? '800' : '600', color: on ? C.accent : C.ink, fontSize: Math.round(14 * C.font) }}>{label}</Text>
    </Pressable>
  );
}

function Option<K extends string>({ title, value, labels, onChange, id }: { title: string; value: K; labels: Record<K, string>; onChange: (v: K) => void; id: string }) {
  return (
    <View style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Text style={[s.body, { fontWeight: '700' }]}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
        {(Object.keys(labels) as K[]).map((k) => (
          <Choice key={k} label={labels[k]} on={value === k} onPress={() => onChange(k)} testID={`opt-${id}-${k}`} />
        ))}
      </View>
    </View>
  );
}

const bool = (v: boolean) => String(v) as 'true' | 'false';

export function StyleScreen() {
  const st = useStyle();
  const { activeTripId, ledger, hasTrips, showToast } = useApp();
  const p = st.preset;
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const set = (patch: Partial<StylePreset>) => st.update(patch);
  const on = p.widgets;
  const toggleWidget = (w: WidgetId) => set({ widgets: on.includes(w) ? on.filter((x) => x !== w) : [...on, w] });
  const move = (w: WidgetId, d: -1 | 1) => {
    const i = on.indexOf(w);
    const j = i + d;
    if (i < 0 || j < 0 || j >= on.length) return;
    const n = [...on];
    [n[i], n[j]] = [n[j], n[i]];
    set({ widgets: n });
  };

  return (
    <Screen>
      <Card testID="structure-card">
        <H>화면 구조</H>
        <Sub>앱을 열었을 때 무엇이 먼저 보일지, 아래 탭을 어떻게 나눌지 골라요. 색·글씨는 그대로예요.</Sub>
        <View style={{ gap: 8, marginTop: 8 }}>
          {LAYOUTS.map((lo) => {
            const sel = st.structure.id === lo.id;
            return (
              <Pressable
                key={lo.id}
                onPress={() => st.setStructure(lo.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                testID={`structure-${lo.id}`}
                style={{ padding: 12, borderRadius: C.radiusSm, borderWidth: 2, borderColor: sel ? C.accent : C.line, backgroundColor: sel ? C.tint : C.card, minHeight: 44 }}
              >
                <Text style={[s.body, { fontWeight: '800' }]}>
                  {sel ? '● ' : '○ '}
                  {lo.name}
                </Text>
                <Sub>{lo.desc}</Sub>
                <Sub style={{ color: C.accentInk }}>탭: {lo.tabs.map((t) => t.label).join(' · ')}</Sub>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Card>
        <H>화면 모드</H>
        <Sub>스타일·프리셋을 바꿔도 여기서 고른 모드가 그대로 유지돼요.</Sub>
        <ModePicker />
      </Card>

      <Card>
        <H>기본 스타일</H>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {BUILTIN.map((b) => {
            const sel = p.id === b.id;
            return (
              <Pressable key={b.id} onPress={() => st.select(b.id)} accessibilityRole="radio" accessibilityState={{ selected: sel }} testID={`style-${b.id}`} style={{ width: '47%', flexGrow: 1, alignItems: 'center', padding: 6, borderRadius: 12, borderWidth: 2, borderColor: sel ? C.accent : 'transparent' }}>
                <Thumb p={b} dark={st.dark} w={120} />
                <Text style={[s.sub, { fontWeight: '800', color: C.ink, marginTop: 6 }]}>{b.name}</Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Card>
        <H>나만의 프리셋</H>
        {st.custom.length ? null : <Sub>아래 직접 꾸미기나 세부 설정을 고치면 지금 스타일을 바탕으로 나만의 프리셋이 만들어져요. 여러 개 저장하고 이름을 붙일 수 있어요.</Sub>}
        {st.custom.map((c) => {
          const sel = p.id === c.id;
          const baseName = BUILTIN.find((b) => b.id === c.base)?.name;
          return (
            <View key={c.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
              {editing === c.id ? (
                <Row style={{ gap: 8 }}>
                  <TextInput value={name} onChangeText={setName} autoFocus style={[s.input, { flex: 1 }]} placeholder="프리셋 이름" placeholderTextColor={C.placeholder} testID="preset-name" />
                  <Button small title="저장" onPress={() => (st.rename(c.id, name), setEditing(null))} testID="preset-name-save" />
                </Row>
              ) : (
                <Pressable onPress={() => st.select(c.id)} accessibilityRole="radio" accessibilityState={{ selected: sel }} testID={`preset-${c.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: paletteOf(c.palette, st.dark).acc }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontWeight: sel ? '800' : '600' }]}>{c.name}</Text>
                    <Sub>
                      {baseName ? `${baseName} 기반` : '직접 만듦'} · {sel ? '사용 중' : '사용 중 아님'}
                    </Sub>
                  </View>
                  <Pressable onPress={() => (setEditing(c.id), setName(c.name))} hitSlop={8} accessibilityRole="button" testID={`preset-rename-${c.id}`}>
                    <Text style={{ color: C.accent, fontWeight: '700' }}>이름</Text>
                  </Pressable>
                  <Pressable onPress={() => setConfirmDel(confirmDel === c.id ? null : c.id)} hitSlop={8} accessibilityRole="button" testID={`preset-del-${c.id}`}>
                    <Text style={{ color: C.spent, fontWeight: '700' }}>지우기</Text>
                  </Pressable>
                </Pressable>
              )}
              {confirmDel === c.id ? (
                <Row style={{ gap: 8, marginTop: 8 }}>
                  <Sub style={{ flex: 1 }}>'{c.name}'을(를) 지울까요?</Sub>
                  <Button small kind="danger" title="지우기" onPress={() => (st.remove(c.id), setConfirmDel(null), showToast({ text: `'${c.name}'을(를) 지웠어요`, action: { label: '되돌리기', run: st.undo } }))} testID="preset-del-ok" />
                </Row>
              ) : null}
            </View>
          );
        })}
        <Pressable onPress={() => st.createFrom(p.id)} accessibilityRole="button" testID="preset-new" style={{ paddingVertical: 12 }}>
          <Text style={{ color: C.accent, fontWeight: '800' }}>＋ 지금 스타일로 새 프리셋 만들기</Text>
        </Pressable>
      </Card>

      {hasTrips && activeTripId ? (
        <Card>
          <Toggle
            label={`'${ledger.trip.name}' 여행에만 이 스타일 쓰기`}
            hint={st.tripPresetId ? `이 여행을 볼 때는 '${p.name}'을(를) 써요. 끄면 전체 스타일로 돌아가요.` : '켜면 이 여행을 볼 때만 지금 스타일을 따로 써요.'}
            value={!!st.tripPresetId}
            onChange={(v) => st.setForTrip(activeTripId, v ? p.id : null)}
          />
        </Card>
      ) : null}

      <LookBuilder />

      <CoachSpot id="style-detail">
      <Card testID="style-detail">
        <H>그 밖의 설정</H>
        <Sub>
          지금: {p.name}
          {p.builtin ? ' (기본 스타일을 고치면 복사본이 나만의 프리셋으로 저장돼요)' : ''}
        </Sub>
        <Text style={[s.label, { marginTop: 12 }]}>디자인 (그 밖)</Text>
        <Option id="layout" title="배치" value={p.layout} labels={OPTION_LABEL.layout} onChange={(v) => set({ layout: v })} />
        <Option id="tablabel" title="탭 글자" value={bool(p.tabLabels)} labels={OPTION_LABEL.tabLabels} onChange={(v) => set({ tabLabels: v === 'true' })} />

        <Text style={[s.label, { marginTop: 14 }]}>기능</Text>
        <Option id="start" title="앱 열면 처음 화면" value={p.startScreen} labels={OPTION_LABEL.startScreen} onChange={(v) => set({ startScreen: v })} />
        <Option id="currency" title="금액 표시" value={p.currencyFirst} labels={OPTION_LABEL.currencyFirst} onChange={(v) => set({ currencyFirst: v })} />
        <Option id="today" title="오늘 예산" value={p.todayBudget} labels={OPTION_LABEL.todayBudget} onChange={(v) => set({ todayBudget: v })} />

        <Text style={[s.label, { marginTop: 14 }]}>'지금 여행' 화면 카드 (켜고 끄기 · 순서)</Text>
        <Sub>'지금 여행' 화면을 길게 눌러도 바로 고칠 수 있어요.</Sub>
        <WidgetEditor widgets={on} onToggle={toggleWidget} onMove={move} onReorder={(widgets) => set({ widgets })} />

        {!p.builtin ? (
          <View style={{ marginTop: 12 }}>
            <Button kind="secondary" title="기본값으로" onPress={() => st.reset(p.id)} testID="preset-reset" />
          </View>
        ) : null}
      </Card>
      </CoachSpot>
    </Screen>
  );
}

/** 카드 켜고 끄기 + 끌어서(≡) 또는 ▲▼로 순서 바꾸기 (화면 스타일과 '지금 여행' 편집 모드에서 같이 쓴다). */
export function WidgetEditor({ widgets, onToggle, onMove, onReorder }: { widgets: WidgetId[]; onToggle: (w: WidgetId) => void; onMove: (w: WidgetId, d: -1 | 1) => void; onReorder: (next: WidgetId[]) => void }) {
  const off = ALL_WIDGETS.filter((w) => !widgets.includes(w));
  const row = (w: WidgetId, handle: React.ReactNode | null) => {
    const i = widgets.indexOf(w);
    const shown = i >= 0;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line, opacity: shown ? 1 : 0.55 }} testID={`widget-row-${w}`}>
        {handle ?? <View style={{ width: 34 }} />}
        <View style={{ flex: 1 }}>
          <Text style={[s.body, { fontWeight: '700' }]}>{WIDGETS[w].name}</Text>
          <Sub>{WIDGETS[w].text}</Sub>
        </View>
        {shown ? (
          <>
            <Arrow label="▲" disabled={i === 0} onPress={() => onMove(w, -1)} testID={`widget-up-${w}`} />
            <Arrow label="▼" disabled={i === widgets.length - 1} onPress={() => onMove(w, 1)} testID={`widget-down-${w}`} />
          </>
        ) : null}
        <Pressable onPress={() => onToggle(w)} accessibilityRole="switch" accessibilityState={{ checked: shown }} testID={`widget-toggle-${w}`} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: shown ? C.btn : C.soft }}>
          <Text style={{ color: shown ? C.onBtn : C.ink, fontWeight: '700', fontSize: 13 }}>{shown ? '켜짐' : '꺼짐'}</Text>
        </Pressable>
      </View>
    );
  };
  return (
    <View style={{ marginTop: 6 }}>
      <Sub>≡ 를 누른 채 위아래로 끌면 순서가 바뀌어요.</Sub>
      <DragList keys={widgets} onReorder={onReorder} renderRow={(w, handle) => row(w, handle)} testID="widget-drag" />
      {off.map((w) => (
        <View key={w}>{row(w, null)}</View>
      ))}
    </View>
  );
}

function Arrow({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} accessibilityRole="button" testID={testID} style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: C.soft, opacity: disabled ? 0.3 : 1 }}>
      <Text style={{ color: C.ink, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}
