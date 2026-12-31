/**
 * 화면 스타일 > 직접 꾸미기: 10개 항목(글씨체·색·카드 모양·그림자·모서리·간격·아이콘·맨 위 카드·상단·아래 탭)을 하나씩 고른다.
 * 고르면 앱 전체가 바로 바뀌고, 위의 작은 미리보기도 같이 바뀐다.
 * 시작점(기본 스타일·나만의 프리셋) 불러오기, 되돌리기, 무작위, 요약 복사, 새 프리셋으로 저장.
 */
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStyle } from '../style/StyleProvider';
import { BUILTIN, LOOK_ITEMS, lookSummary, pickLook, randomLook, type LookKey, type StylePreset } from '../style/presets';
import { C, FONTS, PALETTES, cardTone, mix, paletteOf, type FontId, type PaletteId } from '../ui/theme';
import { Card, H, Ico, Row, Sub, s } from '../ui/kit';
import { useApp } from '../store';

export function LookBuilder() {
  const st = useStyle();
  const { showToast } = useApp();
  const p = st.preset;
  const [open, setOpen] = useState<LookKey | null>(null);
  /** 처음엔 자주 바꾸는 3개만 (색·글씨체·간격·크기). */
  const [all, setAll] = useState(false);
  const easy = p.density === 'xl' && p.tab === 'bar' && p.tabLabels;
  const set = (patch: Partial<StylePreset>) => st.update(patch);
  const starts = [...BUILTIN, ...st.custom.filter((c) => c.id !== p.id)];

  return (
    <Card testID="style-build">
      <H>직접 꾸미기</H>
      <Sub>항목마다 하나씩 고르면 앱 전체가 바로 바뀌어요.{p.builtin ? ' 기본 스타일을 고치면 복사본이 나만의 프리셋으로 저장돼요.' : ` 지금 '${p.name}'에 저장돼요.`}</Sub>

      <LookPreview p={p} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        <SmallBtn icon="arrow-undo-outline" label="되돌리기" disabled={!st.canUndo} onPress={st.undo} testID="look-undo" />
        <SmallBtn icon="shuffle-outline" label="무작위" onPress={() => set(randomLook())} testID="look-random" />
        <SmallBtn
          icon="copy-outline"
          label="요약 복사"
          onPress={() => {
            Clipboard.setStringAsync(lookSummary(p)).catch(() => {});
            showToast({ text: '지금 조합을 글로 복사했어요' });
          }}
          testID="look-copy"
        />
        <SmallBtn icon="bookmark-outline" label="새 프리셋으로 저장" onPress={() => (st.createFrom(p.id, `${p.name} 복사`), showToast({ text: '지금 조합을 새 프리셋으로 저장했어요' }))} testID="look-save" />
      </View>

      <Text style={[s.label, { marginTop: 14 }]}>시작점 (고르면 10개 항목이 그 값으로 바뀌어요)</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {starts.map((b) => (
          <Pressable key={b.id} onPress={() => set(pickLook(b))} accessibilityRole="button" testID={`look-start-${b.id}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
            <Swatches id={b.palette} />
            <Text style={{ color: C.ink, fontWeight: '600', fontSize: 13 }}>{b.name}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable
        onPress={() => {
          if (easy) set({ density: 'normal' });
          else {
            set({ density: 'xl', tab: 'bar', tabLabels: true, shadow: 'none', card: 'outline' });
            st.setStructure('today');
          }
        }}
        accessibilityRole="switch"
        accessibilityState={{ checked: easy }}
        testID="look-easy"
        style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: C.radiusSm, borderWidth: 2, borderColor: easy ? C.accent : C.line, backgroundColor: easy ? C.tint : C.card }}
      >
        <Text style={{ fontSize: 22 }}>🔎</Text>
        <View style={{ flex: 1 }}>
          <Text style={[s.body, { fontWeight: '800' }]}>쉬운 모드 {easy ? '켜짐' : '켜기'}</Text>
          <Sub>아주 큰 글씨 · 이름이 보이는 단순한 탭 · 오늘 중심 화면을 한 번에</Sub>
        </View>
      </Pressable>

      <View style={{ marginTop: 10 }}>
        {LOOK_ITEMS.filter((it) => all || it.key === 'palette' || it.key === 'font' || it.key === 'density').map((it) => {
          const v = String(p[it.key]);
          const isOpen = open === it.key;
          return (
            <View key={it.key} style={{ borderTopWidth: 1, borderTopColor: C.line }}>
              <Pressable onPress={() => setOpen(isOpen ? null : it.key)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} testID={`look-item-${it.key}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 8 }}>
                <Text style={[s.body, { fontWeight: '700', width: 82 }]}>{it.name}</Text>
                <Text style={[s.body, { flex: 1, color: C.accentInk, fontWeight: '700' }]} numberOfLines={1}>
                  {it.options[v] ?? v}
                </Text>
                <Text style={s.sub}>{Object.keys(it.options).length}개</Text>
                <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={C.mute} />
              </Pressable>
              {isOpen ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 }}>
                  {Object.entries(it.options).map(([k, name]) => (
                    <OptionChip key={k} item={it.key} value={k} name={name} on={v === k} onPress={() => set({ [it.key]: k } as Partial<StylePreset>)} />
                  ))}
                  {it.key === 'font' ? (
                    <Sub style={{ width: '100%' }}>
                      주아·고운돋움·본명조는 앱에 들어 있어요. 다른 글씨체는 처음 고를 때 내려받아요 (인터넷 필요, 1~3MB).
                      {st.fontState === 'loading' ? ' 지금 내려받는 중이에요.' : st.fontState === 'error' ? ' 내려받지 못해 기본 글씨로 보여요. 인터넷을 확인한 뒤 다시 골라 주세요.' : ''}
                    </Sub>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
        <Pressable onPress={() => setAll((v) => !v)} accessibilityRole="button" testID="look-all" style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 12, alignItems: 'center' }}>
          <Text style={[s.body, { color: C.accentInk, fontWeight: '800' }]}>{all ? '자주 바꾸는 3개만 보기 ▲' : `나머지 ${LOOK_ITEMS.length - 3}개 항목도 보기 ▼`}</Text>
        </Pressable>
      </View>
    </Card>
  );
}

function SmallBtn({ icon, label, onPress, disabled, testID }: { icon: string; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" testID={testID} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: C.radiusSm + 6, backgroundColor: pressed ? C.line : C.soft, opacity: disabled ? 0.4 : 1 })}>
      <Ionicons name={icon as never} size={15} color={C.ink} />
      <Text style={{ color: C.ink, fontWeight: '700', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

function Swatches({ id, size = 10 }: { id: PaletteId; size?: number }) {
  const sw = paletteOf(id, C.dark && !PALETTES[id].darkOnly);
  return (
    <View style={{ flexDirection: 'row' }}>
      {[sw.bg, sw.acc, sw.acc2].map((c, i) => (
        <View key={i} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c, marginLeft: i ? -3 : 0, borderWidth: 1, borderColor: 'rgba(0,0,0,0.12)' }} />
      ))}
    </View>
  );
}

/** 선택지 하나: 이름 + 작은 그림. */
function OptionChip({ item, value, name, on, onPress }: { item: LookKey; value: string; name: string; on: boolean; onPress: () => void }) {
  let art: React.ReactNode = null;
  if (item === 'palette') art = <Swatches id={value as PaletteId} size={13} />;
  if (item === 'font') {
    const f = FONTS[value as FontId];
    // 앱에 든 글꼴만 바로 보여 준다
    const fam = value === 'jua' || value === 'juanoto' ? 'Jua' : value === 'gowun' ? 'GowunDodum' : value === 'notoserif' ? 'NotoSerifKR' : undefined;
    art = <Text style={{ fontFamily: fam, fontSize: 15, color: C.ink, fontWeight: fam ? 'normal' : f.head ? '800' : '600' }}>가나 Aa</Text>;
  }
  if (item === 'radius') {
    const v = { square: 2, small: 4, round: 6, soft: 8, pill: 10 }[value] ?? 6;
    art = <View style={{ width: 20, height: 16, borderRadius: v, borderWidth: 2, borderColor: C.ink }} />;
  }
  if (item === 'shadow') {
    const sh = { none: undefined, soft: '0px 2px 4px rgba(0,0,0,0.18)', float: '0px 6px 8px -3px rgba(0,0,0,0.4)', hard: `2px 2px 0px ${C.ink}`, glow: `0px 3px 8px ${C.accent}` }[value];
    art = <View style={{ width: 18, height: 14, borderRadius: 4, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, ...(sh ? { boxShadow: sh } : null) }} />;
  }
  if (item === 'card') {
    const box = { flat: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line }, outline: { borderWidth: 1.5, borderColor: C.ink }, tinted: { backgroundColor: cardTone(0) === C.cardBg ? mix(C.card, C.accent, 0.2) : cardTone(2) }, glass: { backgroundColor: 'rgba(255,255,255,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' }, brutal: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.card }, edge: { backgroundColor: C.card, borderLeftWidth: 4, borderLeftColor: C.accent, borderWidth: 1, borderColor: C.line } }[value];
    art = <View style={[{ width: 20, height: 15, borderRadius: 4 }, box]} />;
  }
  if (item === 'density') {
    const n = { compact: 0.85, normal: 1, airy: 1.05, big: 1.15, xl: 1.3 }[value] ?? 1;
    art = <Text style={{ fontSize: Math.round(13 * n), color: C.ink, fontWeight: '800' }}>가</Text>;
  }
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`look-${item}-${value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 18, borderWidth: 1.5, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.tint : C.card }}>
      {art}
      <Text style={{ fontWeight: on ? '800' : '600', color: on ? C.accentInk : C.ink, fontSize: 13.5 }}>{name}</Text>
    </Pressable>
  );
}

/** 작은 '지금 여행' 미리보기: 상단 · 맨 위 카드 · 카드 두 장 · 아래 탭. */
export function LookPreview({ p }: { p: StylePreset }) {
  const tile = (tone: number, icon: string, label: string, value: string) => (
    <View style={[s.card, { flex: 1, padding: Math.round(C.pad * 0.75) }, C.cardKind === 'tinted' && { backgroundColor: cardTone(tone) }]}>
      <View style={{ alignSelf: 'flex-start' }}>
        <Ico name={icon} size={14} />
      </View>
      <Text style={[s.sub, { fontSize: 11, marginTop: 6 }]}>{label}</Text>
      <Text style={{ color: C.ink, fontWeight: '800', fontSize: Math.round(17 * C.font) }}>{value}</Text>
    </View>
  );
  return (
    <View testID="look-preview" style={{ marginTop: 12, borderRadius: 22, borderWidth: 6, borderColor: C.dark ? '#000' : '#16181c', backgroundColor: C.bg, overflow: 'hidden' }}>
      <View style={{ padding: 12, gap: Math.round(C.gap * 0.8) }}>
        <PreviewHead p={p} />
        <PreviewHero p={p} />
        <View style={{ flexDirection: 'row', gap: Math.round(C.gap * 0.8) }}>
          {tile(2, 'train', '다음 · 12:00', '츠키지 점심')}
          {tile(1, 'sun', '맑음', '8°')}
        </View>
      </View>
      <PreviewTab p={p} />
    </View>
  );
}

function PreviewHead({ p }: { p: StylePreset }) {
  const title = { color: C.ink, fontWeight: '800' as const, fontSize: Math.round(19 * C.font) };
  switch (p.top) {
    case 'greet':
      return (
        <View>
          <Sub style={{ fontSize: 11 }}>도쿄 4박 5일 · 2일차</Sub>
          <Text style={[title, { fontSize: Math.round(20 * C.font) }]}>좋은 아침이에요,{'\n'}오늘은 츠키지부터</Text>
        </View>
      );
    case 'band':
      return (
        <View style={{ margin: -12, marginBottom: 0, padding: 12, paddingBottom: 14, backgroundColor: C.accent }}>
          <Text style={{ color: C.onAccent, opacity: 0.85, fontSize: 11 }}>2일차 · 12월 4일</Text>
          <Text style={[title, { color: C.onAccent }]}>도쿄 4박 5일</Text>
        </View>
      );
    case 'photo':
      return (
        <View style={{ height: 70, borderRadius: Math.min(C.radius, 18), backgroundColor: mix(C.accent, '#1d2a44', 0.35), justifyContent: 'flex-end', padding: 10 }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: Math.round(18 * C.font) }}>도쿄 2일차</Text>
        </View>
      );
    case 'center':
      return (
        <View style={{ alignItems: 'center' }}>
          <Text style={title}>도쿄 4박 5일</Text>
          <View style={{ flexDirection: 'row', gap: 5, marginTop: 5 }}>
            {['2일차', '12월 4일', '맑음 8°'].map((c) => (
              <View key={c} style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: C.soft }}>
                <Text style={{ fontSize: 10, color: C.mute }}>{c}</Text>
              </View>
            ))}
          </View>
        </View>
      );
    case 'map':
      return (
        <View style={{ height: 64, borderRadius: Math.min(C.radius, 18), backgroundColor: C.soft, justifyContent: 'center', paddingHorizontal: 14 }}>
          <View style={{ height: 3, backgroundColor: C.accent, borderRadius: 2, transform: [{ rotate: '-6deg' }] }} />
          <Text style={{ position: 'absolute', left: 10, bottom: 6, fontSize: 11, color: C.ink, fontWeight: '700' }}>오늘 4곳 · 이동 1시간 10분</Text>
        </View>
      );
    default:
      return (
        <View>
          <Sub style={{ fontSize: 11 }}>2일차 · 도쿄</Sub>
          <Text style={title}>도쿄 4박 5일</Text>
        </View>
      );
  }
}

function PreviewHero({ p }: { p: StylePreset }) {
  const big = { color: C.ink, fontWeight: '800' as const, fontSize: Math.round(24 * C.font) };
  const base = [s.card, { padding: Math.round(C.pad * 0.8) }, C.cardKind === 'tinted' && { backgroundColor: cardTone(0) }];
  const bar = (on?: string) => (
    <View style={{ flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', gap: 2, marginTop: 8, backgroundColor: on ? mix(C.accent, on, 0.15) : C.soft }}>
      <View style={{ flex: 38, backgroundColor: on ?? C.ink }} />
      <View style={{ flex: 14, backgroundColor: on ? mix(C.accent, on, 0.7) : C.scheduled }} />
      <View style={{ flex: 33, backgroundColor: on ? mix(C.accent, on, 0.42) : C.accent }} />
      <View style={{ flex: 15 }} />
    </View>
  );
  switch (p.budget) {
    case 'solid':
    case 'gradient':
      return (
        <View style={[...base, { backgroundColor: C.accent, borderColor: 'transparent' }, p.budget === 'gradient' && ({ experimental_backgroundImage: `linear-gradient(135deg, ${C.accent}, ${C.accent2})` } as object)]}>
          <Text style={{ color: C.onAccent, opacity: 0.85, fontSize: 11 }}>쓸 수 있는 돈</Text>
          <Text style={[big, { color: C.onAccent }]}>244,440원</Text>
          {bar(C.onAccent)}
        </View>
      );
    case 'donut':
      return (
        <View style={[...base, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
          <View style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 8, borderColor: C.accent, borderTopColor: C.ink, borderRightColor: C.scheduled }} />
          <View>
            <Sub style={{ fontSize: 11 }}>쓸 수 있는 돈</Sub>
            <Text style={big}>244,440원</Text>
          </View>
        </View>
      );
    case 'pass':
      return (
        <View style={[...base, { padding: 0, overflow: 'hidden' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10 }}>
            <Text style={[big, { fontSize: 20 }]}>ICN</Text>
            <Text style={{ color: C.accentInk }}>┈ ✈ ┈</Text>
            <Text style={[big, { fontSize: 20 }]}>NRT</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: C.bg, marginLeft: -6 }} />
            <View style={{ flex: 1, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: C.line }} />
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: C.bg, marginRight: -6 }} />
          </View>
          <View style={{ padding: 10 }}>
            <Sub style={{ fontSize: 11 }}>자유롭게 쓸 수 있는 돈</Sub>
            <Text style={big}>244,440원</Text>
          </View>
        </View>
      );
    case 'strip':
      return (
        <View style={base}>
          <Row>
            <Sub style={{ fontSize: 11 }}>쓸 수 있는 돈</Sub>
            <Text style={[big, { fontSize: 16 }]}>244,440원</Text>
          </Row>
          {bar()}
        </View>
      );
    default:
      return (
        <View style={base}>
          <Sub style={{ fontSize: 11 }}>2일차 · 쓸 수 있는 돈</Sub>
          <Text style={big}>244,440원</Text>
          {bar()}
        </View>
      );
  }
}

const TAB_ICONS = [
  ['home', '🏠', '홈'],
  ['calendar', '🗓️', '일정'],
  ['wallet', '👛', '예산'],
  ['receipt', '🧾', '내역'],
  ['people', '👥', '정산'],
];

function PreviewTab({ p }: { p: StylePreset }) {
  const pill = p.tab === 'pill';
  return (
    <View style={{ backgroundColor: pill ? C.bg : C.card, paddingBottom: pill ? 8 : 0 }}>
      <View style={[{ flexDirection: 'row', justifyContent: 'space-around', backgroundColor: C.card, paddingVertical: p.tab === 'top' ? 0 : 6, paddingHorizontal: 4 }, pill ? { marginHorizontal: 10, borderRadius: 24, borderWidth: 1, borderColor: C.line } : { borderTopWidth: 1, borderTopColor: C.line }]}>
        {TAB_ICONS.map(([ion, emoji, label], i) => {
          const on = i === 0;
          const block = p.tab === 'block' && on;
          const color = block ? C.onAccent : on ? C.accentInk : C.mute;
          return (
            <View key={label} style={[{ flex: 1, alignItems: 'center', paddingVertical: 3, marginHorizontal: 2 }, p.tab === 'top' && { paddingTop: 6, borderTopWidth: 2.5, borderTopColor: on ? C.accent : 'transparent' }, pill && on && { backgroundColor: mix(C.card, C.accent, 0.14), borderRadius: 14 }, block && { backgroundColor: C.accent, borderRadius: 8 }]}>
              {C.icon === 'emoji' ? <Text style={{ fontSize: 14 }}>{emoji}</Text> : <Ionicons name={(on && C.icon !== 'line' ? ion : `${ion}-outline`) as never} size={16} color={color} />}
              {p.tabLabels && p.tab !== 'dot' ? <Text style={{ fontSize: 9, color, fontWeight: on ? '800' : '600' }}>{label}</Text> : null}
              {p.tab === 'dot' ? <View style={{ width: 4, height: 4, borderRadius: 2, marginTop: 2, backgroundColor: on ? C.accent : 'transparent' }} /> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

