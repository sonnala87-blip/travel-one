import React from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { C, onThemeChange } from './theme';
import { NavigationRouteContext } from '@react-navigation/native';
import { CoachSpot, useCoach } from './Coach';

export function Screen({ children, scroll = true }: { children: React.ReactNode; scroll?: boolean }) {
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
  const [locked, setLocked] = React.useState(false);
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
      <ScrollView ref={ref} style={s.screen} contentContainerStyle={s.screenPad} scrollEnabled={!locked} keyboardShouldPersistTaps="handled" scrollEventThrottle={32} onScroll={(e) => (offset.current = e.nativeEvent.contentOffset.y)}>
        {first ? <CoachSpot id="content">{first}</CoachSpot> : null}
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

export function Card({ children, style, onPress, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string }) {
  if (onPress)
    return (
      <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.7 }, style]} accessibilityRole="button">
        {children}
      </Pressable>
    );
  return (
    <View testID={testID} style={[s.card, style]}>
      {children}
    </View>
  );
}

export function H({ children }: { children: React.ReactNode }) {
  return <Text style={s.h}>{children}</Text>;
}

export function Sub({ children, style }: { children: React.ReactNode; style?: object }) {
  return <Text style={[s.sub, style]}>{children}</Text>;
}

export function Row({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.row, style]}>{children}</View>;
}

export function Chip({ label, tone = 'default' }: { label: string; tone?: 'default' | 'ok' | 'warn' | 'review' | 'muted' | 'asset' }) {
  const bg = { default: C.soft, ok: C.okBg, warn: C.warnBg, review: C.reviewBg, muted: C.soft, asset: C.tint }[tone];
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Text style={[s.chipText, tone === 'muted' && { textDecorationLine: 'line-through', color: C.mute }]}>{label}</Text>
    </View>
  );
}

export function Button({ title, onPress, kind = 'primary', disabled, testID, small }: { title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; testID?: string; small?: boolean }) {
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
      <Text style={[s.btnT, small && { fontSize: 14 }, label]}>{title}</Text>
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
          <Text style={[s.segT, value === o.value && { color: C.onBtn }]}>{o.label}</Text>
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
      <Text style={[s.body, { flex: 1, fontWeight: '600' }]}>{text}</Text>
      {action ? <Text style={[s.body, { color: C.accent, fontWeight: '700' }]}>{action} ›</Text> : null}
    </Pressable>
  );
}

export function ListItem({ title, subtitle, right, rightSub, onPress, icon, testID }: { title: string; subtitle?: string; right?: string; rightSub?: string; onPress?: () => void; icon?: string; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.item, pressed && { backgroundColor: C.soft2 }]}>
      {icon ? <Text style={s.icon}>{icon}</Text> : null}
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

export function Empty({ text }: { text: string }) {
  return <Text style={[s.sub, { textAlign: 'center', paddingVertical: 24 }]}>{text}</Text>;
}

const f = (n: number) => Math.round(n * C.font);

const make = () =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: C.bg },
    screenPad: { padding: 16, paddingBottom: 48, gap: 12 },
    card: { backgroundColor: C.card, borderRadius: C.radius, padding: 16, borderWidth: C.cardBorder === 0.5 ? StyleSheet.hairlineWidth : C.cardBorder, borderColor: C.line },
    h: { fontSize: f(17), fontWeight: '800', color: C.ink, marginBottom: 8 },
    sub: { fontSize: f(13), color: C.mute, lineHeight: f(18) },
    body: { fontSize: f(15), color: C.ink, lineHeight: f(21) },
    num: { fontVariant: ['tabular-nums'], fontWeight: '700' },
    big: { fontSize: f(38), fontWeight: '800', color: C.ink, fontVariant: ['tabular-nums'], letterSpacing: -0.5 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, marginRight: 4, marginTop: 4 },
    chipText: { fontSize: f(12), color: C.ink, fontWeight: '600' },
    btn: { minHeight: 46, borderRadius: C.radiusSm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    btnSmall: { minHeight: 36, paddingHorizontal: 12 },
    btnT: { fontSize: f(16), fontWeight: '700' },
    btnPri: { backgroundColor: C.btn },
    btnPriT: { color: C.onBtn },
    btnSec: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
    btnSecT: { color: C.ink },
    btnDanger: { backgroundColor: C.spent },
    btnDangerT: { color: '#ffffff' },
    btnGhost: { backgroundColor: 'transparent' },
    btnGhostT: { color: C.accent },
    label: { fontSize: f(13), color: C.mute, marginBottom: 4, fontWeight: '600' },
    input: { minHeight: 46, borderWidth: 1, borderColor: C.line, borderRadius: C.radiusSm, paddingHorizontal: 12, fontSize: f(16), color: C.ink, backgroundColor: C.card },
    seg: { flexDirection: 'row', backgroundColor: C.soft, borderRadius: C.radiusSm, padding: 3, gap: 3 },
    segItem: { flex: 1, paddingVertical: 8, borderRadius: Math.max(2, C.radiusSm - 2), alignItems: 'center' },
    segOn: { backgroundColor: C.btn },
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
