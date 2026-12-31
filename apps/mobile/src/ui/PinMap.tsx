/**
 * 앱의 지도: 실제 Google 지도 위에 번호 핀과 다니는 순서를 그린다. 핀을 누르면 onPress(i).
 *
 * - 지도 키는 저장소에 없다. 빌드할 때 GitHub Secrets의 GOOGLE_MAPS_ANDROID_KEY를 app.config.js가 넣는다.
 * - 지도 ID(googleMapId)는 쓰지 않는다. 넣으면 무료 표시가 유료(Dynamic Maps)로 바뀐다.
 * - 인터넷이 없거나 지도를 못 불러오면 그림 지도(DrawnMap)로 덮고 다시 시도 버튼을 보여 준다. 늦게라도 뜨면 실제 지도로 돌아온다.
 * - line: 핀을 순서대로 잇는다. 'loop'면 마지막에서 숙소로 돌아오는 점선도. 선은 순서 표시이고 실제 길은 아니다.
 */
import React from 'react';
import { Modal, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Polyline } from 'react-native-maps';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './theme';
import { DrawnMap, MapTag, type Pin, type PinMapProps } from './DrawnMap';
import { PIN_CENTER, PIN_HOTEL, PIN_N, PIN_S } from './pinImages';

export { MapTag, type Pin, type PinMapProps } from './DrawnMap';

/** 이 시간 안에 지도 그림이 안 오면 그림 지도로 덮는다. */
const LOAD_LIMIT_MS = 12_000;

const NIGHT = [
  { elementType: 'geometry', stylers: [{ color: '#2a241d' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#bcae98' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1a1611' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#40372c' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#18242a' }] },
];

/** 좌표가 똑같은 핀(대략적인 위치)은 겹치지 않게 둥글게 조금 벌린다. */
export function spread(pins: Pin[]): Array<{ latitude: number; longitude: number }> {
  const seen = new Map<string, number>();
  return pins.map((p) => {
    const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    if (!n) return { latitude: p.lat, longitude: p.lng };
    const a = n * 1.05;
    const r = 0.0012;
    return { latitude: p.lat + r * Math.sin(a), longitude: p.lng + (r * Math.cos(a)) / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180)) };
  });
}

const imageOf = (p: Pin, on: boolean) => {
  if (p.kind === 'hotel') return PIN_HOTEL;
  if (p.kind === 'center') return PIN_CENTER;
  const n = Number(p.label);
  const set = on ? PIN_S : PIN_N;
  return set[Math.min(set.length, Math.max(1, Number.isFinite(n) ? n : 1)) - 1];
};

export function PinMap(props: PinMapProps) {
  const { height = 210, full, badge, testID } = props;
  /** 지도가 늦다: 그 위에 그림 지도를 덮어 둔다. 뒤에서는 계속 불러오고, 뜨면 저절로 걷힌다. */
  const [slow, setSlow] = React.useState(false);
  const [tries, setTries] = React.useState(0);
  const [big, setBig] = React.useState(false);
  const { height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <View testID={testID} style={{ height, borderRadius: full ? 0 : C.radius, overflow: 'hidden', backgroundColor: C.soft, marginBottom: full ? 0 : 10 }}>
      {/* 크게 보는 동안에는 작은 지도를 내린다: 지도 두 개를 같이 띄우면 큰 지도가 안 뜨는 일이 있었다 */}
      {big ? null : <GoogleMap key={tries} {...props} height={height} onSlow={() => setSlow(true)} onLoaded={() => setSlow(false)} />}
      {slow ? (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
          <DrawnMap
            {...props}
            testID={undefined}
            badge={
              full ? undefined : (
                <>
                  {badge}
                  <MapTag text="지도가 아직 안 떠서 그림 지도로 보여요" />
                </>
              )
            }
          />
          {full ? (
            <View style={{ position: 'absolute', left: 8, right: 8, top: props.inset?.top ?? 8, flexDirection: 'row' }} pointerEvents="none">
              <MapTag text="지도가 아직 안 떠서 그림 지도로 보여요" />
            </View>
          ) : null}
          <Pressable onPress={() => (setSlow(false), setTries((n) => n + 1))} accessibilityRole="button" testID={testID ? `${testID}-retry` : undefined} hitSlop={8} style={{ position: 'absolute', right: 10, bottom: (props.inset?.bottom ?? 0) + (full ? 10 : 20), backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', boxShadow: '0px 1px 4px rgba(0,0,0,0.3)' }}>
            <Text style={{ color: C.accentInk, fontWeight: '700', fontSize: 14 }}>지도 다시 불러오기</Text>
          </Pressable>
        </View>
      ) : null}
      {badge && !slow ? (
        <View style={{ position: 'absolute', left: 8, top: 8, right: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} pointerEvents="none">
          {badge}
        </View>
      ) : null}
      {!full && !slow ? (
        <Pressable onPress={() => setBig(true)} accessibilityRole="button" accessibilityLabel="지도 크게 보기" testID={testID ? `${testID}-big` : undefined} hitSlop={6} style={{ position: 'absolute', right: 10, bottom: 10, width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', boxShadow: '0px 1px 4px rgba(0,0,0,0.3)' }}>
          <Ionicons name="expand-outline" size={20} color={C.ink} />
        </Pressable>
      ) : null}
      {big ? (
        <Modal visible animationType="slide" onRequestClose={() => setBig(false)} statusBarTranslucent navigationBarTranslucent>
          <View style={{ flex: 1, backgroundColor: C.bg }}>
            <PinMap {...props} height={H} full badge={undefined} testID={testID ? `${testID}-full` : undefined} inset={{ top: insets.top + 70, bottom: insets.bottom + 24 }} />
            <Pressable onPress={() => setBig(false)} accessibilityRole="button" accessibilityLabel="지도 닫기" testID="map-close" style={{ position: 'absolute', left: 14, top: insets.top + 10, height: 44, borderRadius: 22, paddingHorizontal: 18, backgroundColor: C.card, flexDirection: 'row', gap: 6, alignItems: 'center', boxShadow: '0px 1px 4px rgba(0,0,0,0.3)' }}>
              <Ionicons name="close" size={20} color={C.ink} />
              <Text style={{ color: C.ink, fontWeight: '700', fontSize: 16 }}>닫기</Text>
            </Pressable>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

function GoogleMap({ pins, height = 210, line, selected, onPress, badge, focusLeg, inset, testID, onSlow, onLoaded }: PinMapProps & { onSlow: () => void; onLoaded?: () => void }) {
  const ref = React.useRef<MapView>(null);
  const [ready, setReady] = React.useState(false);
  const loaded = React.useRef(false);
  const born = React.useRef(Date.now());
  const slow = React.useRef(onSlow);
  slow.current = onSlow;
  React.useEffect(() => {
    const h = setTimeout(() => !loaded.current && slow.current(), LOAD_LIMIT_MS);
    return () => clearTimeout(h);
  }, []);

  const at = spread(pins);
  const sig = at.map((p) => `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`).join('|');
  const sel = selected != null && selected >= 0 && selected < at.length ? selected : null;
  const hot = !!focusLeg && !!line && sel != null && sel > 0;
  const padding = { top: inset?.top ?? (badge ? 44 : 8), right: 8, bottom: inset?.bottom ?? 8, left: 8 };

  const fit = (points: typeof at, animated: boolean) => {
    if (!points.length) return;
    const lat = points.map((p) => p.latitude);
    const lng = points.map((p) => p.longitude);
    const wide = Math.max(Math.max(...lat) - Math.min(...lat), Math.max(...lng) - Math.min(...lng));
    // 한 곳이거나 아주 가까우면 동네가 보이는 크기로
    if (wide < 0.003) {
      const cam = { center: { latitude: (Math.max(...lat) + Math.min(...lat)) / 2, longitude: (Math.max(...lng) + Math.min(...lng)) / 2 }, zoom: 15 };
      return animated ? ref.current?.animateCamera(cam) : ref.current?.setCamera(cam);
    }
    ref.current?.fitToCoordinates(points, { edgePadding: { top: 36, right: 36, bottom: 36, left: 36 }, animated });
  };
  const leg = () => (sel == null ? at : hot ? [at[sel - 1], at[sel]] : [at[sel]]);
  // 고른 곳으로 확대해 둔 지도: 아래 카드 때문에 높이만 바뀌면 전체가 아니라 그 구간에 다시 맞춘다
  const zoomed = React.useRef('');
  React.useEffect(() => {
    if (ready) fit(zoomed.current === sig ? leg() : at, false);
  }, [ready, sig, height]); // eslint-disable-line react-hooks/exhaustive-deps
  // 고르면 앞 장소와 고른 장소가 함께 보이게
  React.useEffect(() => {
    if (!ready) return;
    zoomed.current = sel != null ? sig : '';
    if (sel != null) fit(leg(), true);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!at.length) return <View style={{ height }} />;
  return (
    <MapView
      ref={ref}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
      style={{ height, width: '100%' }}
      initialRegion={{ ...at[0], latitudeDelta: 0.06, longitudeDelta: 0.06 }}
      mapPadding={padding}
      customMapStyle={C.dark ? NIGHT : undefined}
      // iOS(Apple 지도)는 onMapLoaded를 보내지 않아서 준비되면 뜬 것으로 본다
      onMapReady={() => (setReady(true), Platform.OS !== 'android' && (loaded.current = true))}
      onMapLoaded={() => {
        // 테스트 앱 빌드의 지도 확인(map_check.py)이 이 줄을 읽는다
        if (!loaded.current) console.info(`[map] ${testID ?? '-'} ${Date.now() - born.current}ms`);
        loaded.current = true;
        onLoaded?.();
      }}
      toolbarEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      showsIndoors={false}
      loadingEnabled
      loadingBackgroundColor={C.soft}
      loadingIndicatorColor={C.accent}
    >
      {line ? at.slice(1).map((p, i) => <Polyline key={`l${i}`} coordinates={[at[i], p]} strokeColor={C.dark ? '#f2e9da' : '#2b2419'} strokeWidth={3} lineDashPattern={pins[i + 1].dashed ? [12, 10] : undefined} />) : null}
      {line === 'loop' && at.length > 2 ? <Polyline coordinates={[at[at.length - 1], at[0]]} strokeColor={C.dark ? '#bcae98' : '#8a7d6b'} strokeWidth={2} lineDashPattern={[12, 10]} /> : null}
      {hot ? <Polyline key={`hot${sel}`} coordinates={[at[sel - 1], at[sel]]} strokeColor="#b04c13" strokeWidth={6} zIndex={2} /> : null}
      {pins.map((p, i) => (
        <Marker
          key={`p${i}-${p.kind ?? ''}-${p.label}`}
          coordinate={at[i]}
          image={imageOf(p, sel === i)}
          anchor={{ x: 0.5, y: 0.5 }}
          title={p.name}
          opacity={p.dim ? 0.5 : 1}
          zIndex={sel === i ? 100 : p.kind === 'hotel' ? 50 : 10}
          tracksViewChanges={false}
          onPress={() => p.kind !== 'center' && onPress?.(i)}
        />
      ))}
    </MapView>
  );
}
