import React from 'react';
import { Dimensions, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { C, cardTone, onThemeChange } from './theme';
import Ionicons from '@expo/vector-icons/Ionicons';
import { NavigationRouteContext } from '@react-navigation/native';
import { CoachSpot, useCoach } from './Coach';

/**
 * sticky: 첫 덩어리(요약 카드)를 스크롤해도 화면 위에 붙여 둔다.
 * onScrolled: 조금이라도 내려갔는지 알려 준다 (붙은 카드를 작게 줄일 때).
 */
export function Screen({ children, scroll = true, sticky, stickyBg, resetKey, onScrolled }: { children: React.ReactNode; scroll?: boolean; /** 바뀌면 맨 위로 올린다 */ resetKey?: string | number; sticky?: boolean; /** 붙여 둔 덩어리의 바탕 */ stickyBg?: string; onScrolled?: (past: boolean) => void }) {
  const past = React.useRef(false);
  const coach = useCoach();
  const route = React.useContext(NavigationRouteContext);
  const ref = React.useRef<ScrollView>(null);
  const offset = React.useRef(0);
  // 사용법이 화면 밖을 가리키면 여기를 스크롤한다
  React.useEffect(() => {
    if (!scroll || !coach || !route?.key) return;
    const key = route.key;
    coach.scroller(key, { scrollBy: (dy) => ref.current?.scrollTo({ y: Math.max(0, offset.current + dy), animated: false }) });
    return () => coach.scroller(key, null);
  }, [coach, route?.key, scroll]);
  React.useEffect(() => ref.current?.scrollTo({ y: 0, animated: false }), [resetKey]);
  const [locked, setLocked] = React.useState(false);
  // 키보드가 올라오면: 그 높이만큼 아래 여백을 주고, 누른 입력칸이 키보드에 가려지면 위로 올린다
  // (edge-to-edge 화면에서는 안드로이드가 화면을 줄여 주지 않는다)
  const [kb, setKb] = React.useState(0);
  React.useEffect(() => {
    if (!scroll || Platform.OS === 'web') return;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const h = e.endCoordinates.height;
      setKb(h);
      setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput?.() as unknown as View | null;
        if (!input?.measureInWindow) return;
        try {
          input.measureInWindow((_x, y, _w, ih) => {
            const kbTop = Dimensions.get('window').height - h;
            const over = y + ih + 24 - kbTop;
            if (over > 0) ref.current?.scrollTo({ y: offset.current + over, animated: true });
          });
        } catch {
          /* 잴 수 없으면 그대로 */
        }
      }, 60);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => (show.remove(), hide.remove());
  }, [scroll]);
  const api = React.useMemo<ScreenScroll>(
    () => ({
      scrollIntoView: (target, margin = 12) => {
        const sv = ref.current as unknown as View | null;
        if (!sv || !target) return;
        try {
          sv.measureInWindow((_x, top) => target.measureInWindow((_tx, ty) => ref.current?.scrollTo({ y: Math.max(0, offset.current + ty - top - margin), animated: true })));
        } catch {
          /* 잴 수 없으면 그대로 */
        }
      },
      setLocked,
      toTop: () => ref.current?.scrollTo({ y: 0, animated: false }),
    }),
    [],
  );
  if (!scroll) return <View style={s.screen}>{children}</View>;
  // 사용법이 '이 화면'을 가리킬 때 쓰는 첫 덩어리
  const [first, ...rest] = React.Children.toArray(children);
  return (
    <ScreenScrollCtx.Provider value={api}>
      <ScrollView ref={ref} style={s.screen} contentContainerStyle={[s.screenPad, sticky ? { paddingTop: 0 } : null, kb ? { paddingBottom: 48 + kb } : null]} scrollEnabled={!locked} keyboardShouldPersistTaps="handled" scrollEventThrottle={32} stickyHeaderIndices={sticky ? [0] : undefined} onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y;
        const p = offset.current > 40;
        if (onScrolled && p !== past.current) (past.current = p, onScrolled(p));
      }}>
        {first ? <CoachSpot id="content">{sticky ? <View style={{ backgroundColor: stickyBg ?? C.bg, marginHorizontal: -16, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6 }}>{first}</View> : first}</CoachSpot> : null}
        {rest}
      </ScrollView>
    </ScreenScrollCtx.Provider>
  );
}

/** 화면 스크롤 다루기: 어떤 View를 화면 위쪽으로 스크롤해 보이게, 끌어서 옮기는 동안 스크롤 막기. */
export interface ScreenScroll {
  scrollIntoView: (target: View | null | undefined, margin?: number) => void;
  setLocked: (on: boolean) => void;
  toTop: () => void;
}
const ScreenScrollCtx = React.createContext<ScreenScroll | null>(null);
export const useScreenScroll = () => React.useContext(ScreenScrollCtx);

/** tone: 파스텔 채움 카드일 때 카드마다 다른 옅은 색 (0~3). */
export function Card({ children, style, onPress, testID, tone }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string; tone?: number }) {
  const t = tone != null && C.cardKind === 'tinted' ? { backgroundColor: cardTone(tone) } : null;
  if (onPress)
    return (
      <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [s.card, t, pressed && { opacity: 0.7 }, style]} accessibilityRole="button">
        {children}
      </Pressable>
    );
  return (
    <View testID={testID} style={[s.card, t, style]}>
      {children}
    </View>
  );
}

/** 숫자·시각처럼 제목 글꼴을 쓰지 않을 큰 글자. */
export const NUM_FONT = Platform.OS === 'ios' ? 'System' : 'sans-serif';

const LEAD_EMOJI = /^(?:[\u231A-\u23FF\u2600-\u2604\u2607-\u2712\u2719-\u27B0\u2B50\u{1F000}-\u{1FAFF}][\uFE0F\u200D]*)+\s+(?=\S)/u;
/** 이모지 아이콘을 고르지 않았으면 글 앞의 장식 이모지를 뺀다 (기본 스타일은 선 아이콘만). */
/** 문장 가운데 붙는 이모지: 아이콘 모양을 이모지로 골랐을 때만 보인다. */
export const em = (x?: string): string => (C.icon === 'emoji' && x ? `${x} ` : '');
export const plain = <T,>(x: T): T => (C.icon !== 'emoji' && typeof x === 'string' ? (x.replace(LEAD_EMOJI, '') as T) : x);

export function H({ children }: { children: React.ReactNode }) {
  return <Text style={s.h}>{plain(children)}</Text>;
}

export function Sub({ children, style }: { children: React.ReactNode; style?: object }) {
  return <Text style={[s.sub, style]}>{plain(children)}</Text>;
}

export function Row({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.row, style]}>{children}</View>;
}

export function Chip({ label, tone = 'default' }: { label: string; tone?: 'default' | 'ok' | 'warn' | 'review' | 'muted' | 'asset' }) {
  const bg = { default: C.soft, ok: C.okBg, warn: C.warnBg, review: C.reviewBg, muted: C.soft, asset: C.tint }[tone];
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Text style={[s.chipText, tone === 'muted' && { textDecorationLine: 'line-through', color: C.mute }]}>{plain(label)}</Text>
    </View>
  );
}

export function Button({ title, onPress, kind = 'primary', disabled, testID, small, icon }: { title: string; /** 글 뒤 아이콘 (화면 모양이 승차권·첫 장일 때만 보인다) */ icon?: IonName; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; testID?: string; small?: boolean }) {
  const box: ViewStyle = { primary: s.btnPri, secondary: s.btnSec, danger: s.btnDanger, ghost: s.btnGhost }[kind];
  const label = { primary: s.btnPriT, secondary: s.btnSecT, danger: s.btnDangerT, ghost: s.btnGhostT }[kind];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.btn, small && s.btnSmall, box, (pressed || disabled) && { opacity: disabled ? 0.4 : 0.75 }]}
    >
      {icon && C.skin !== 'plain' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={[s.btnT, small && { fontSize: f(15) }, label, { flexShrink: 1 }]}>{plain(title)}</Text>
          <Ionicons name={icon} size={small ? 18 : 22} color={(label as { color: string }).color} />
        </View>
      ) : (
        <Text style={[s.btnT, small && { fontSize: f(15) }, label]}>{plain(title)}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={C.placeholder} style={s.input} {...props} />
    </View>
  );
}

export function Toggle({ label, value, onChange, disabled, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <Row style={{ paddingVertical: 10, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={s.body}>{label}</Text>
        {hint ? <Text style={s.sub}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} trackColor={{ true: C.accent, false: C.reserve }} thumbColor={C.dark ? '#e9edf2' : '#ffffff'} />
    </Row>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.segItem, value === o.value && s.segOn]} accessibilityRole="button" accessibilityState={{ selected: value === o.value }}>
          <Text style={[s.segT, value === o.value && { color: C.onSel }]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Bar({ parts, height = 14 }: { parts: Array<{ value: number; color: string }>; height?: number }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0) || 1;
  return (
    <View style={[s.bar, { height, borderRadius: height / 2 }]}>
      {parts.map((p, i) => (
        <View key={i} style={{ flex: Math.max(0, p.value) / total, backgroundColor: p.color }} />
      ))}
    </View>
  );
}

export function Progress({ ratio, color = C.accent }: { ratio: number; color?: string }) {
  const r = Math.max(0, Math.min(1, ratio));
  return (
    <View style={s.prog}>
      <View style={{ width: `${r * 100}%`, backgroundColor: ratio >= 1 ? C.spent : ratio >= 0.8 ? C.scheduled : color, height: '100%', borderRadius: 3 }} />
    </View>
  );
}

export function Banner({ text, tone = 'warn', onPress, action }: { text: string; tone?: 'warn' | 'ok' | 'review'; onPress?: () => void; action?: string }) {
  const bg = { warn: C.warnBg, ok: C.okBg, review: C.reviewBg }[tone];
  const border = { warn: C.spent, ok: C.free, review: C.scheduled }[tone];
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[s.banner, { backgroundColor: bg, borderColor: border }]} accessibilityRole={onPress ? 'button' : undefined}>
      <Text style={[s.body, { flex: 1, fontWeight: '600' }]}>{plain(text)}</Text>
      {action ? <Text style={[s.body, { color: C.accent, fontWeight: '700' }]}>{action} ›</Text> : null}
    </Pressable>
  );
}

export function ListItem({ title, subtitle, right, rightSub, onPress, icon, testID }: { title: string; subtitle?: string; right?: string; rightSub?: string; onPress?: () => void; icon?: string; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.item, pressed && { backgroundColor: C.soft2 }]}>
      {icon ? (iconKeyOf(icon) && C.icon !== 'emoji' ? <View style={{ width: 40 }}><Ico name={icon} size={16} /></View> : <Text style={s.icon}>{icon}</Text>) : null}
      <View style={{ flex: 1 }}>
        <Text style={s.body} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={s.sub} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? (
        <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
          <Text style={[s.body, s.num]}>{right}</Text>
          {rightSub ? <Text style={s.sub}>{rightSub}</Text> : null}
        </View>
      ) : null}
      {onPress ? <Text style={[s.sub, { marginLeft: 6 }]}>›</Text> : null}
    </Pressable>
  );
}

type IonName = React.ComponentProps<typeof Ionicons>['name'];
/** 아이콘 이름 → 선 아이콘·이모지. */
export const ICON_SET: Record<string, { ion: string; emoji: string }> = {
  train: { ion: 'train', emoji: '🚇' },
  rail: { ion: 'train', emoji: '🚄' },
  car: { ion: 'car', emoji: '🚗' },
  walk: { ion: 'walk', emoji: '🚶' },
  sun: { ion: 'sunny', emoji: '☀️' },
  cloud: { ion: 'partly-sunny', emoji: '🌤️' },
  rain: { ion: 'rainy', emoji: '🌧️' },
  snow: { ion: 'snow', emoji: '❄️' },
  coin: { ion: 'wallet', emoji: '👛' },
  ppl: { ion: 'people', emoji: '👥' },
  food: { ion: 'restaurant', emoji: '🍜' },
  bag: { ion: 'bag-handle', emoji: '🛍️' },
  bus: { ion: 'bus', emoji: '🚌' },
  bed: { ion: 'bed', emoji: '🏨' },
  plane: { ion: 'airplane', emoji: '✈️' },
  ticket: { ion: 'ticket', emoji: '🎟️' },
  pin: { ion: 'location', emoji: '📍' },
  card: { ion: 'card', emoji: '💳' },
  bell: { ion: 'notifications', emoji: '🔔' },
  map: { ion: 'map', emoji: '🗺️' },
  receipt: { ion: 'receipt', emoji: '🧾' },
  camera: { ion: 'camera', emoji: '📷' },
  cal: { ion: 'calendar', emoji: '📅' },
  check: { ion: 'checkmark-circle', emoji: '✅' },
  add: { ion: 'add-circle', emoji: '➕' },
  gift: { ion: 'gift', emoji: '🎁' },
  star: { ion: 'star', emoji: '⭐' },
  home: { ion: 'home', emoji: '🏠' },
  person: { ion: 'person', emoji: '👤' },
  photos: { ion: 'images', emoji: '🖼️' },
  trips: { ion: 'briefcase', emoji: '🧳' },
  edit: { ion: 'create', emoji: '✏️' },
  doc: { ion: 'document-text', emoji: '📑' },
  mail: { ion: 'mail', emoji: '✉️' },
  search: { ion: 'search', emoji: '🔎' },
  target: { ion: 'options', emoji: '🎯' },
  link: { ion: 'link', emoji: '🔗' },
  palette: { ion: 'color-palette', emoji: '🎨' },
  shield: { ion: 'shield-checkmark', emoji: '🛡️' },
  lab: { ion: 'flask', emoji: '🧪' },
  help: { ion: 'help-circle', emoji: '❓' },
};
/** 이모지 → 아이콘 이름 (예전 화면이 이모지로 넘기는 아이콘). */
const FROM_EMOJI: Record<string, string> = Object.fromEntries(Object.entries(ICON_SET).map(([k, v]) => [v.emoji, k]));
Object.assign(FROM_EMOJI, { '🍽️': 'food', '🍱': 'food', '☕': 'food', '🚕': 'bus', '🚆': 'train', '🚄': 'train', '🛫': 'plane', '🏠': 'home', '🗓️': 'cal', '💰': 'coin', '💵': 'coin', '🎫': 'ticket', '🛒': 'bag', '⛅': 'cloud', '☁️': 'cloud', '🌦️': 'rain', '💴': 'coin', '📄': 'doc' });
export const iconKeyOf = (emoji: string) => FROM_EMOJI[emoji];

/**
 * 고른 아이콘 모양으로 그린다: 옅은 네모 칸·선만·색 동그라미·두 가지 색·이모지.
 * name은 ICON_SET 이름 또는 이모지. 모르는 이모지는 그대로 보인다.
 */
export function Ico({ name, size = 19, color }: { name: string; size?: number; color?: string }) {
  const key = ICON_SET[name] ? name : iconKeyOf(name);
  const set = key ? ICON_SET[key] : undefined;
  const box = Math.round(size * 1.9);
  const mode = C.icon;
  const emoji = set?.emoji ?? name;
  if (mode === 'emoji' || !set) {
    return (
      <View style={{ width: box, height: box, borderRadius: box / 2, backgroundColor: mode === 'emoji' ? C.soft : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: size }}>{emoji}</Text>
      </View>
    );
  }
  const filled = set.ion as IonName;
  const outline = `${set.ion}-outline` as IonName;
  if (mode === 'line') return <Ionicons name={outline} size={size + 3} color={color ?? C.accentInk} />;
  if (mode === 'solid')
    return (
      <View style={{ width: box, height: box, borderRadius: box / 2, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={outline} size={size} color={C.onAccent} />
      </View>
    );
  if (mode === 'duo')
    return (
      <View style={{ width: box, height: box, borderRadius: Math.round(C.radius * 0.6) + 4, backgroundColor: cardMix(C.accent2, 0.2), alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={filled} size={size} color={cardMix(C.accent, 0.35)} style={{ position: 'absolute' }} />
        <Ionicons name={outline} size={size} color={C.accentInk} />
      </View>
    );
  return (
    <View style={{ width: box, height: box, borderRadius: Math.round(C.radius * 0.6), backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={outline} size={size} color={color ?? C.accentInk} />
    </View>
  );
}
const cardMix = (c: string, t: number) => {
  // 카드 색에 c를 t만큼 섞기
  const h = (x: string) => parseInt(x.slice(1, 7), 16);
  const a = h(C.card);
  const b = h(c);
  const ch = (n: number, sh: number) => {
    const x = (a >> sh) & 255;
    const y = (n >> sh) & 255;
    return Math.round(x + (y - x) * t);
  };
  return `#${[16, 8, 0].map((sh) => ch(b, sh).toString(16).padStart(2, '0')).join('')}`;
};

/** 한 줄 요약. 누르면 아래로 펼쳐진다. */
export function Fold({ title, summary, children, last, testID, icon, open: start = false }: { title: string; /** 이름 앞 아이콘 (화면 모양이 승차권·첫 장일 때만) */ icon?: IonName; summary?: string; children: React.ReactNode; last?: boolean; testID?: string; open?: boolean }) {
  const [open, setOpen] = React.useState(start);
  return (
    <View style={last ? null : { borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} testID={testID} style={({ pressed }) => ({ minHeight: C.skin === 'plain' ? 56 : 64, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.6 : 1 })}>
        {icon && C.skin !== 'plain' ? <Ionicons name={icon} size={22} color={C.ink} /> : null}
        <Text style={[s.body, { fontWeight: '600', flexShrink: 0 }]}>{title}</Text>
        <Text style={[s.sub, { flex: 1, textAlign: 'right' }]} numberOfLines={1}>
          {summary ?? ''}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.mute} />
      </Pressable>
      {open ? <View style={{ paddingBottom: 14 }}>{children}</View> : null}
    </View>
  );
}

/** 왼쪽 이름, 오른쪽 값 한 줄. */
export function Line({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <Row style={{ gap: 12, paddingVertical: 5, alignItems: 'flex-start' }}>
      <Text style={[s.sub, { flexShrink: 0 }]}>{label}</Text>
      <Text style={[s.sub, { flex: 1, textAlign: 'right', color: warn ? C.spent : C.ink, fontWeight: '600' }]}>{value}</Text>
    </Row>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text style={[s.sub, { textAlign: 'center', paddingVertical: 24 }]}>{text}</Text>;
}

const f = (n: number) => Math.round(n * C.font);

const make = () =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: C.bg },
    screenPad: { padding: 16, paddingBottom: 48, gap: C.gap },
    card: {
      backgroundColor: C.cardBg,
      borderRadius: C.radius,
      padding: C.pad,
      borderWidth: C.cardBorder === 0.5 ? StyleSheet.hairlineWidth : C.cardBorder,
      borderColor: C.cardBorderColor,
      ...(C.cardEdge ? { borderLeftWidth: C.cardEdge, borderLeftColor: C.accent } : null),
      ...(C.shadow ? { boxShadow: C.shadow } : null),
    },
    h: { fontSize: f(18), fontWeight: '700', color: C.ink, marginBottom: 8 },
    sub: { fontSize: f(14), color: C.mute, lineHeight: f(20) },
    body: { fontSize: f(16), color: C.ink, lineHeight: f(23) },
    num: { fontVariant: ['tabular-nums'], fontWeight: '700' },
    big: { fontSize: f(34), fontWeight: '800', color: C.ink, fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, marginRight: 4, marginTop: 4 },
    chipText: { fontSize: f(13), color: C.ink, fontWeight: '600' },
    btn: { minHeight: C.skin === 'plain' ? 50 : 56, borderRadius: C.radiusSm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    btnSmall: { minHeight: 42, paddingHorizontal: 12 },
    btnT: { fontSize: f(17), textAlign: 'center', fontWeight: '700' },
    btnPri: { backgroundColor: C.btn },
    btnPriT: { color: C.onBtn },
    btnSec: { backgroundColor: C.card, borderWidth: 1.5, borderColor: C.dark || C.calm ? C.line : C.accent },
    btnSecT: { color: C.dark || C.calm ? C.ink : C.accentInk },
    btnDanger: { backgroundColor: C.spent },
    btnDangerT: { color: '#ffffff' },
    btnGhost: { backgroundColor: 'transparent' },
    btnGhostT: { color: C.accent },
    label: { fontSize: f(14), color: C.mute, marginBottom: 4, fontWeight: '600' },
    input: { minHeight: 46, borderWidth: 1.5, borderColor: C.line, borderRadius: C.radiusSm, paddingHorizontal: 12, fontSize: f(16), color: C.ink, backgroundColor: C.card },
    seg: { flexDirection: 'row', backgroundColor: C.soft, borderRadius: C.radiusSm, padding: 3, gap: 3 },
    segItem: { flex: 1, paddingVertical: 8, borderRadius: Math.max(2, C.radiusSm - 2), alignItems: 'center' },
    segOn: { backgroundColor: C.sel },
    segT: { fontSize: f(14), fontWeight: '700', color: C.ink },
    bar: { flexDirection: 'row', overflow: 'hidden', backgroundColor: C.soft },
    prog: { height: 6, backgroundColor: C.soft, borderRadius: 3, overflow: 'hidden', marginTop: 4 },
    banner: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: C.radiusSm, borderWidth: 1, gap: 8 },
    item: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
    icon: { fontSize: 20, width: 32 },
  });

/** 공통 모양. 색·모양이 바뀌면 같은 객체의 값을 새로 채운다. */
export const s = make();
onThemeChange(() => Object.assign(s, make()));
