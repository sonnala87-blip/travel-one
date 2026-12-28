/** 나라 → 도시를 골라 들르는 도시(경유지) 순서와 도시별 박 수를 정한다. */
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DESTINATIONS, findDestination } from '@travel-one/core';
import { Button, Field, Row, Sub, s } from './kit';
import { C } from './theme';

export interface StopDraft {
  country: string;
  city: string;
  /** 마지막 도시는 무시하고 남은 밤 전부. */
  nights: number;
}

export function ChoiceChip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.chip, { paddingVertical: 7, paddingHorizontal: 12, backgroundColor: on ? C.btn : C.card, borderWidth: 1.5, borderColor: on ? C.btn : C.line }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Text style={[s.chipText, on && { color: C.onBtn }]}>{label}</Text>
    </Pressable>
  );
}

/** 입력용으로 바꾼다: 마지막 도시는 박 수를 비워 남은 밤을 모두 준다. */
export const toStopInput = (stops: StopDraft[]) => stops.map((x, i) => (i === stops.length - 1 ? { country: x.country, city: x.city } : x));

/** totalNights: 여행 전체 박 수 (날짜가 잘못됐으면 null). */
export function StopsEditor({ stops, onChange, totalNights }: { stops: StopDraft[]; onChange: (s: StopDraft[]) => void; totalNights: number | null }) {
  const [picking, setPicking] = useState(stops.length === 0);
  const [country, setCountry] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const dest = country ? findDestination(country) : undefined;
  const used = stops.slice(0, -1).reduce((a, x) => a + x.nights, 0);
  const lastNights = totalNights == null ? null : totalNights - used;

  const add = (city: string) => {
    const c = city.trim();
    if (!country || !c) return;
    // 앞 도시에 1박 이상을 주고 새 도시를 마지막에 붙인다
    const next = stops.map((x) => ({ ...x, nights: Math.max(1, x.nights) }));
    if (next.length && totalNights != null) {
      const last = next[next.length - 1];
      const room = totalNights - next.slice(0, -1).reduce((a, x) => a + x.nights, 0);
      last.nights = Math.max(1, Math.min(last.nights > 1 ? last.nights : Math.floor(room / 2), room - 1));
    }
    onChange([...next, { country, city: c.slice(0, 30), nights: 1 }]);
    setCustom('');
    setCountry(null);
    setPicking(false);
  };
  const remove = (i: number) => onChange(stops.filter((_, k) => k !== i));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= stops.length) return;
    const next = [...stops];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const setNights = (i: number, n: number) => onChange(stops.map((x, k) => (k === i ? { ...x, nights: Math.max(1, n) } : x)));

  return (
    <View>
      {stops.map((x, i) => {
        const d = findDestination(x.country);
        const last = i === stops.length - 1;
        return (
          <Row key={`${x.country}-${x.city}-${i}`} style={{ paddingVertical: 6, gap: 6, borderBottomWidth: 1, borderBottomColor: C.soft }}>
            <Text style={[s.body, { flex: 1 }]} testID={`stop-${i}`}>
              {i === 0 ? '출발 도시' : `경유지 ${i}`} · {d?.flag} {x.city}
            </Text>
            {last ? (
              <Text style={[s.sub, { color: lastNights != null && lastNights < (stops.length > 1 ? 1 : 0) ? C.spent : C.mute }]}>{lastNights == null ? '남은 밤' : `${Math.max(0, lastNights)}박`}</Text>
            ) : (
              <Row style={{ gap: 4 }}>
                <Button small kind="ghost" title="−" onPress={() => setNights(i, x.nights - 1)} disabled={x.nights <= 1} testID={`stop-${i}-minus`} />
                <Text style={s.sub}>{x.nights}박</Text>
                <Button small kind="ghost" title="+" onPress={() => setNights(i, x.nights + 1)} disabled={lastNights != null && lastNights <= 1} testID={`stop-${i}-plus`} />
              </Row>
            )}
            {i > 0 ? <Button small kind="ghost" title="↑" onPress={() => move(i, -1)} /> : null}
            <Button small kind="ghost" title="✕" onPress={() => remove(i)} testID={`stop-${i}-remove`} />
          </Row>
        );
      })}
      {stops.length > 1 ? <Sub style={{ marginTop: 6 }}>마지막 도시는 남은 밤을 모두 묵어요. 도시를 옮기는 날에는 이동 일정이 자동으로 들어가요.</Sub> : null}

      {picking ? (
        <View style={{ marginTop: 10 }}>
          <Sub>{country ? `${dest?.flag} ${dest?.name}의 어느 도시예요?` : stops.length ? '다음에 갈 나라를 골라 주세요' : '먼저 나라를 골라 주세요'}</Sub>
          {!country ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {DESTINATIONS.map((d) => (
                <ChoiceChip key={d.code} label={`${d.flag} ${d.name}`} on={false} onPress={() => setCountry(d.code)} testID={`dest-${d.code}`} />
              ))}
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {dest?.cities.map((c) => (
                  <ChoiceChip key={c.name} label={c.name} on={false} onPress={() => add(c.name)} testID={`city-${c.name}`} />
                ))}
              </View>
              <Row style={{ gap: 8, alignItems: 'flex-end', marginTop: 8 }}>
                <View style={{ flex: 1 }}>
                  <Field label="목록에 없으면 직접 입력" value={custom} onChangeText={setCustom} onSubmitEditing={() => add(custom)} placeholder="도시 이름" testID="city-custom" />
                </View>
                <View style={{ marginBottom: 12 }}>
                  <Button small kind="secondary" title="추가" onPress={() => add(custom)} disabled={!custom.trim()} testID="city-custom-add" />
                </View>
              </Row>
              <Button small kind="ghost" title="← 나라 다시 고르기" onPress={() => setCountry(null)} />
            </>
          )}
          {stops.length ? <Button small kind="ghost" title="취소" onPress={() => setPicking(false)} /> : null}
        </View>
      ) : (
        <View style={{ marginTop: 10 }}>
          <Button
            small
            kind="secondary"
            title="+ 경유지 추가"
            onPress={() => setPicking(true)}
            disabled={stops.length >= 10 || (totalNights != null && stops.length > 0 && totalNights - used < 2)}
            testID="stop-add"
          />
          {totalNights != null && stops.length > 0 && totalNights - used < 2 ? <Sub style={{ marginTop: 4 }}>경유지를 더 넣으려면 여행 기간을 늘리거나 앞 도시의 박 수를 줄여 주세요.</Sub> : null}
        </View>
      )}
    </View>
  );
}
