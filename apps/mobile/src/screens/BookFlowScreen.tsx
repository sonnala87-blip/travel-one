/**
 * 일정 확정 후 단계별 예약: 항공편 → 호텔 → 여행지(입장권 등) → 이동편.
 * 일정에 이미 있는 항공편·호텔·장소를 그대로 가져와 예약 사이트로 연결한다 (실제 결제·예약 API를 붙이기 전까지는 외부 사이트).
 * 예약을 마쳤으면 '예약 완료'로 표시하고 다음 단계로 간다. 표시는 이 휴대폰에 여행별로 저장된다.
 */
import { GROUND, transportKind } from '../tripTransport';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import { stopForDay, transferOnDay, type ItineraryItem } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Banner, Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';

type StepId = 'flight' | 'hotel' | 'spot' | 'move';
/** 국내 이동 수단 (여행 계획하기에서 항공편 대신 고른 것). */
const STEPS0: Array<{ id: StepId; label: string; icon: string; empty: string }> = [
  { id: 'flight', label: '항공편', icon: '✈️', empty: '일정에 항공편이 없어요. 이미 샀다면 다음으로 넘어가세요.' },
  { id: 'hotel', label: '호텔', icon: '🏨', empty: '일정에 숙소가 없어요. 이미 예약했다면 다음으로 넘어가세요.' },
  { id: 'spot', label: '여행지', icon: '🎟️', empty: '미리 사야 할 입장권이 없어요 (무료이거나 현장 결제).' },
  { id: 'move', label: '이동편', icon: '🚆', empty: '미리 예약할 이동편이 없어요. 현지 교통은 탈 때 내면 돼요.' },
];

interface Booking {
  key: string;
  title: string;
  sub: string;
  cost: number;
  links: Array<{ label: string; url: string }>;
}

const KEY = (tripId: string) => `travel-one/booking-flow/v1/${tripId}`;
const q = encodeURIComponent;
const MOVE_RE = /기차|열차|신칸센|KTX|철도|버스|리무진|페리|배|렌터카|공항철도/;

export function BookFlowScreen() {
  const { ledger: l, showToast } = useApp();
  const nav = useNavigation<Nav>();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [confirmedAt, setConfirmedAt] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const tripId = l.trip.tripId;
  // 국내 여행에서 기차·버스·자차를 골랐으면 첫 단계는 '교통편'
  // 도보·필요 없음을 골랐으면 교통편 단계 없이 숙소부터
  const tk = transportKind(l.trip, l.itinerary);
  const STEPS = tk === 'ground' ? STEPS0.map((x) => (x.id === 'flight' ? { ...x, label: '교통편', icon: '🚄', empty: '일정에 교통편이 없어요. 이미 샀다면 다음으로 넘어가세요.' } : x)) : tk === 'none' ? STEPS0.filter((x) => x.id !== 'flight') : STEPS0;

  const city = (d: number) => stopForDay(l.trip, d)?.city ?? l.trip.stops?.[0]?.city ?? '';
  const lists = useMemo(() => {
    const tl = l.timeline();
    const date = (d: number) => l.dayIso(d);
    const out: Record<StepId, Booking[]> = { flight: [], hotel: [], spot: [], move: [] };
    for (const it of tl) {
      if (it.category === '교통' && GROUND.test(it.transport ?? '')) {
        // 국내 이동 수단 (SRT·KTX·새마을·고속버스·자차): 항공편 대신 그 예매처로
        const tr = it.transport ?? '';
        const links: Booking['links'] = /SRT/.test(tr)
          ? [{ label: 'SRT 예매', url: 'https://etk.srail.kr/' }]
          : /KTX|새마을/.test(tr)
            ? [{ label: '코레일 예매', url: 'https://www.letskorail.com/' }]
            : /고속버스/.test(tr)
              ? [{ label: '고속버스 예매', url: 'https://www.kobus.co.kr/' }]
              : [{ label: '길찾기', url: `https://map.naver.com/p/search/${q(city(it.day))}` }];
        out.flight.push(item(it, `${date(it.day).slice(5).replace('-', '/')} ${it.time ?? ''} · ${tr}`, links));
      } else if (it.transport === '항공') {
        const m = /([A-Z]{3})\s*→\s*([A-Z]{3})/.exec(it.title);
        const query = m ? `Flights from ${m[1]} to ${m[2]} on ${date(it.day)}` : `${it.title} ${date(it.day)}`;
        out.flight.push(item(it, `${date(it.day).slice(5).replace('-', '/')} ${it.time ?? ''} · ${it.place ?? ''}`, [
          { label: 'Google 항공권', url: `https://www.google.com/travel/flights?q=${q(query)}&hl=ko&curr=KRW` },
          { label: '스카이스캐너', url: m ? `https://www.skyscanner.co.kr/transport/flights/${m[1].toLowerCase()}/${m[2].toLowerCase()}/${date(it.day).slice(2).replace(/-/g, '')}/` : 'https://www.skyscanner.co.kr/' },
        ]));
      } else if (it.category === '숙박') {
        const name = it.title.replace(/\s*체크인.*$/, '');
        const nights = Number(/\((\d+)박\)/.exec(it.title)?.[1] ?? 1);
        const cin = date(it.day);
        const cout = l.dayIso(it.day + nights);
        out.hotel.push(item(it, `${cin.slice(5).replace('-', '/')} 체크인 · ${nights}박 · ${city(it.day)}`, [
          { label: 'Booking.com', url: `https://www.booking.com/searchresults.ko.html?ss=${q(`${name} ${city(it.day)}`)}&checkin=${cin}&checkout=${cout}&group_adults=${l.trip.members.length}` },
          { label: 'Google 호텔', url: `https://www.google.com/travel/hotels?q=${q(`${name} ${city(it.day)}`)}&checkin=${cin}&checkout=${cout}&hl=ko&curr=KRW` },
        ]));
      } else if (MOVE_RE.test(it.transport ?? '') || (it.category === '교통' && it.estimatedCost > 0)) {
        out.move.push(item(it, `${it.day + 1}일차 ${it.time ?? ''} · ${it.transport ?? it.category}`, [{ label: '예약 찾기', url: `https://www.google.com/search?q=${q(`${city(it.day)} ${it.title} ${it.transport ?? ''} 예약`)}` }]));
      } else if ((it.category === '관광' || it.category === '쇼핑') && it.estimatedCost > 0) {
        out.spot.push(item(it, `${it.day + 1}일차 ${it.time ?? ''} · 1인 ${won(it.estimatedCost)}`, [
          { label: 'Klook', url: `https://www.klook.com/ko/search/result/?query=${q(`${city(it.day)} ${it.title}`)}` },
          { label: '마이리얼트립', url: `https://www.myrealtrip.com/search?q=${q(`${city(it.day)} ${it.title}`)}` },
        ]));
      }
    }
    // 도시를 옮기는 날의 이동편 (일정에 따로 적지 않았어도)
    for (let d = 0; d < l.trip.days; d++) {
      const mv = transferOnDay(l.trip, d);
      if (!mv) continue;
      const key = `move-${d}`;
      out.move.push({ key, title: `${mv[0].city} → ${mv[1].city}`, sub: `${d + 1}일차 ${date(d).slice(5).replace('-', '/')} · 도시 이동`, cost: 0, links: [{ label: '기차·버스 찾기', url: `https://www.google.com/search?q=${q(`${mv[0].city} ${mv[1].city} 기차 버스 예약 ${date(d)}`)}` }] });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(KEY(tripId))
      .then((v) => {
        if (!alive) return;
        const saved = v ? (JSON.parse(v) as { confirmedAt?: string; done?: string[] }) : {};
        const at = saved.confirmedAt ?? new Date().toISOString();
        const d = new Set(saved.done ?? []);
        setConfirmedAt(at);
        setDone(d);
        const first = STEPS.findIndex((st) => lists[st.id].some((b) => !d.has(b.key)));
        setStep(first >= 0 ? first : 0);
        if (!saved.confirmedAt) AsyncStorage.setItem(KEY(tripId), JSON.stringify({ confirmedAt: at, done: [] })).catch(() => {});
      })
      .catch(() => setConfirmedAt(new Date().toISOString()));
    return () => {
      alive = false;
    };
  }, [tripId]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (key: string) =>
    setDone((cur) => {
      const n = new Set(cur);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      AsyncStorage.setItem(KEY(tripId), JSON.stringify({ confirmedAt, done: [...n] })).catch(() => {});
      return n;
    });

  const st = STEPS[step];
  const list = lists[st.id];
  const left = list.filter((b) => !done.has(b.key)).length;
  const last = step === STEPS.length - 1;
  const at = confirmedAt ? new Date(confirmedAt) : null;

  return (
    <Screen>
      <Banner tone="ok" text={`✅ 일정을 확정했어요${at ? ` (${at.getMonth() + 1}/${at.getDate()})` : ''}. 순서대로 예약해요.`} />
      <Row style={{ gap: 6, justifyContent: 'flex-start', flexWrap: 'wrap' }}>
        {STEPS.map((x, i) => {
          const all = lists[x.id].length > 0 && lists[x.id].every((b) => done.has(b.key));
          return (
            <Pressable key={x.id} onPress={() => setStep(i)} accessibilityRole="button" testID={`book-step-${x.id}`} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 2, borderColor: i === step ? C.accent : C.line, backgroundColor: i === step ? C.accent : C.card }}>
              <Text style={{ fontWeight: '800', color: i === step ? C.onAccent : C.ink }}>
                {all ? '✓' : i + 1} {x.label}
              </Text>
            </Pressable>
          );
        })}
      </Row>
      <Card>
        <H>
          {st.icon} {step + 1}단계 · {st.label} 예약
        </H>
        <Sub>{list.length ? `예약 사이트에서 예약한 뒤 '예약 완료'를 눌러 주세요. ${left ? `남은 ${left}건` : '이 단계는 다 했어요'}` : st.empty}</Sub>
        {list.map((b) => {
          const ok = done.has(b.key);
          return (
            <View key={b.key} style={{ marginTop: 10, padding: 12, borderRadius: C.radiusSm, borderWidth: 2, borderColor: ok ? C.free : C.line, backgroundColor: C.card }} testID={`book-item-${b.key}`}>
              <Row style={{ alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '800' }, ok && { color: C.mute }]}>{b.title}</Text>
                  <Sub>{b.sub}</Sub>
                </View>
                {b.cost ? <Text style={[s.body, s.num]}>{won(b.cost)}</Text> : null}
              </Row>
              <Row style={{ gap: 6, marginTop: 8, justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                {b.links.map((x) => (
                  <Pressable key={x.url} onPress={() => Linking.openURL(x.url).catch(() => {})} accessibilityRole="link" style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: C.radiusSm, borderWidth: 1.5, borderColor: C.accent }}>
                    <Text style={{ fontWeight: '800', color: C.accentInk }}>{x.label} ↗</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => toggle(b.key)} accessibilityRole="checkbox" accessibilityState={{ checked: ok }} testID={`book-done-${b.key}`} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: C.radiusSm, backgroundColor: ok ? C.free : C.soft }}>
                  <Text style={{ fontWeight: '800', color: ok ? '#ffffff' : C.ink }}>{ok ? '✓ 예약 완료' : '예약 완료 표시'}</Text>
                </Pressable>
              </Row>
            </View>
          );
        })}
      </Card>
      <Row style={{ gap: 8 }}>
        {step > 0 ? (
          <View style={{ flex: 1 }}>
            <Button kind="secondary" title="‹ 이전 단계" onPress={() => setStep(step - 1)} />
          </View>
        ) : null}
        <View style={{ flex: 2 }}>
          <Button
            title={last ? (left ? '나중에 마저 하기' : '예약 모두 끝') : `${left && list.length ? '건너뛰고 ' : ''}다음: ${STEPS[step + 1].label} ›`}
            onPress={() => {
              if (!last) return setStep(step + 1);
              const all = STEPS.every((x) => lists[x.id].every((b) => done.has(b.key)));
              showToast({ text: all ? '예약을 모두 마쳤어요. 즐거운 여행 되세요!' : '예약 진행 상황을 저장했어요' });
              nav.goBack();
            }}
            testID="book-next"
          />
        </View>
      </Row>
      <Sub>실제 결제는 각 예약 사이트에서 해요. 예약 확인 메일을 전달하면 결제 내역에 자동으로 들어와요.</Sub>
    </Screen>
  );
}

function item(it: ItineraryItem, sub: string, links: Booking['links']): Booking {
  return { key: it.id, title: it.title, sub, cost: it.isPaid ? 0 : it.estimatedCost, links };
}
