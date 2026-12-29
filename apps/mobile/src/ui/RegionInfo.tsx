/**
 * 조사한 지역 자료를 보여 주는 칸들: 자료가 실제인지 예시인지, 여행 시기(기온·붐빔·축제), 선물, 출처.
 */
import React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { checkedCities, placeDataLevel, regionFor, seasonInfo, type Crowd, type OffSeasonPick, type RegionData, type RegionFestival } from '@travel-one/core';
import { priceText, won } from '../format';
import { Ico, Card, Chip, H, Row, Sub, s } from './kit';
import { C } from './theme';

const open = (url?: string) => url && Linking.openURL(url).catch(() => {});
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const day = (iso: string) => iso.replace(/-/g, '.');

/** 이 도시 장소가 실제 조사 자료인지 예시인지. */
export function DataLevelNote({ country, city, short }: { country: string; city: string; short?: boolean }) {
  const level = placeDataLevel(country, city);
  if (level === 'checked')
    return (
      <View testID="data-checked" style={{ marginTop: 8, flexDirection: 'row' }}>
        <Chip label={`실제 장소로 짜요 · ${day(regionFor(country, city)!.checkedAt)} 확인`} tone="ok" />
      </View>
    );
  const others = checkedCities(country);
  const text =
    level === 'rough'
      ? '장소 이름은 실제지만 요금·운영 시간은 확인 전이에요.'
      : '장소 이름도 가상이라 그대로 여행하면 안 돼요.';
  return (
    <View testID="data-sample" style={{ marginTop: 8, padding: 10, borderRadius: C.radiusSm, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.scheduled, backgroundColor: C.reviewBg }}>
      <Text style={[s.body, { fontWeight: '900' }]}>예시 코스예요. 실제 추천이 아니에요</Text>
      <Sub>{`아직 조사 중인 도시예요. ${text}`}</Sub>
      {!short && others.length ? <Sub style={{ marginTop: 2 }}>지금 실제 장소로 짤 수 있는 곳: {others.join(', ')}</Sub> : null}
    </View>
  );
}

const CROWD: Record<Crowd, { label: string; tone: 'warn' | 'default' | 'ok' }> = { peak: { label: '성수기', tone: 'warn' }, normal: { label: '보통', tone: 'default' }, low: { label: '비수기', tone: 'ok' } };

/** 이 여행 시기의 기온·붐빔·축제. */
export function SeasonCard({ req }: { req: { country: string; city: string; startDate: string; endDate: string } }) {
  const x = seasonInfo(req);
  if (!x) return null;
  const c = x.climate;
  return (
    <Card testID="season-card">
      <Row>
        <H>{x.months.join('·')}월의 {req.city}</H>
        {x.crowd ? <Chip label={CROWD[x.crowd].label} tone={CROWD[x.crowd].tone} /> : null}
      </Row>
      {c?.avg != null ? (
        <Text style={s.body}>
          평균 {c.avg}도{c.low != null && c.high != null ? ` (${c.low}~${c.high}도)` : ''}
          {c.rainDays ? ` · 비 오는 날 한 달에 ${Math.round(c.rainDays)}일쯤` : ''}
          {c.snowDays && c.snowDays >= 1 ? ` · 눈 ${Math.round(c.snowDays)}일쯤` : ''}
        </Text>
      ) : null}
      {x.crowdNote ? <Sub style={{ marginTop: 2 }}>{x.crowdNote}</Sub> : null}
      {x.festivals.map((f) => (
        <Fest key={f.name} f={f} when={`${md(f.start!)}${f.end && f.end !== f.start ? `~${md(f.end)}` : ''}`} />
      ))}
      {x.maybeFestivals.map((f) => (
        <Fest key={f.name} f={f} when="해마다 이맘때 · 이번 날짜 발표 전" muted />
      ))}
    </Card>
  );
}

function Fest({ f, when, muted }: { f: RegionFestival; when: string; muted?: boolean }) {
  return (
    <Pressable onPress={() => open(f.source)} accessibilityRole="link" style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'flex-start' }}>
      {C.icon === 'emoji' ? <Text style={{ fontSize: 16 }}>🎉</Text> : <Ico name="cal" size={16} color={C.mute} />}
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontWeight: '700' }, muted && { color: C.mute }]}>{f.name}</Text>
        <Sub>{[when, muted ? '' : f.place].filter(Boolean).join(' · ')}</Sub>
      </View>
    </Pressable>
  );
}

/** 추천 선물. */
export function GiftList({ region }: { region: RegionData }) {
  return (
    <View style={{ marginTop: 8 }} testID="gift-list">
      {region.gifts.map((g) => (
        <Pressable key={g.name} onPress={() => open(g.source)} accessibilityRole="link" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.soft }}>
          <Text style={{ fontSize: 22 }}>🎁</Text>
          <View style={{ flex: 1 }}>
            <Text style={[s.body, { fontWeight: '700' }]}>{g.name}</Text>
            <Sub>{[g.where, g.area !== g.where ? g.area : '', g.hours ? `🕘 ${g.hours}` : ''].filter(Boolean).join(' · ')}</Sub>
            {g.note ? <Sub>{g.note}</Sub> : null}
          </View>
          <Text style={[s.sub, s.num, { color: C.ink }]}>{g.price ? won(g.price) : '가격 확인 필요'}</Text>
        </Pressable>
      ))}
      <Sub style={{ marginTop: 6 }}>{day(region.checkedAt)}에 확인한 가격이에요.</Sub>
    </View>
  );
}

/** 위치를 확인하지 못해 코스에 넣지 않은 곳 + 자료 출처. */
export function CheckedNotes({ region }: { region: RegionData }) {
  return (
    <View style={{ marginTop: 10 }} testID="checked-notes">
      {region.unplaced.length ? (
        <>
          <Text style={[s.body, { fontWeight: '800' }]}>코스에는 안 넣은 곳</Text>
          <Sub>정확한 위치를 아직 확인하지 못했어요. 가 보고 싶으면 지도에서 찾아 일정에 직접 넣어 주세요.</Sub>
          {region.unplaced.map((p) => (
            <Pressable key={p.name} onPress={() => open(p.source)} accessibilityRole="link" style={{ paddingVertical: 6 }}>
              <Text style={s.body}>
                {p.emoji} {p.name}
              </Text>
              <Sub>{[p.area, p.hours, priceText(p.cost ?? 0, p.cost == null)].filter(Boolean).join(' · ')}</Sub>
            </Pressable>
          ))}
        </>
      ) : null}
      <Sub style={{ marginTop: 8 }}>
        {day(region.checkedAt)}에 여행 사이트·블로그·관광청 글로 조사했어요. 요금과 시간은 바뀔 수 있으니 가기 전에 한 번 더 확인해 주세요. 장소를 누르면 확인한 곳을 볼 수 있어요. 위치: 공개 지도 (© OpenStreetMap contributors, Overture Maps).
      </Sub>
    </View>
  );
}

/** 제철이 아니거나 쉬는 곳이라는 한 줄. */
export function OffSeasonNote({ text }: { text: string }) {
  return (
    <View style={{ marginTop: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: C.reviewBg }}>
      <Text style={[s.sub, { color: C.dark ? '#f3c260' : '#8a4b00', fontWeight: '700' }]}>🍂 {text}</Text>
    </View>
  );
}

/** 여행 시기와 철이 안 맞아 코스에서 뺀 곳과 대신 갈 만한 곳 (Son 2026-12-27). */
export function OffSeasonBox({ picks, theme, onOpen }: { picks: OffSeasonPick[]; theme: string; onOpen: (placeId: string) => void }) {
  return (
    <View style={{ marginTop: 10, padding: 12, borderRadius: C.radiusSm, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }} testID={`course-off-season-${theme}`}>
      <Text style={[s.body, { fontWeight: '800' }]}>🍂 철이 안 맞아 뺐어요</Text>
      {picks.map((p) => (
        <View key={p.name} style={{ marginTop: 8 }}>
          <Text style={[s.body, { fontWeight: '700', color: C.mute }]}>
            {p.emoji} {p.name}
          </Text>
          <Sub>{p.text}</Sub>
          {p.instead.map((q) =>
            q.inCourse ? (
              <Pressable key={q.placeId} onPress={() => onOpen(q.placeId)} accessibilityRole="button" hitSlop={4}>
                <Sub style={{ color: C.accentInk, fontWeight: '700', marginTop: 2 }}>
                  대신 {q.emoji} {q.name} · 이 코스에 넣었어요 ›
                </Sub>
              </Pressable>
            ) : (
              <Sub key={q.placeId} style={{ color: C.ink, marginTop: 2 }}>
                대신 {q.emoji} {q.name} 어때요?
              </Sub>
            ),
          )}
        </View>
      ))}
      <Sub style={{ marginTop: 8 }}>코스에 없는 곳은 편집에서 고치기를 눌러 바꿔 넣을 수 있어요.</Sub>
    </View>
  );
}
