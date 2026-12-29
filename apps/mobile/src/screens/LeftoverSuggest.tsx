/**
 * 남은 예산 제안 페이지 (일정 화면 '+ 일정 추가'에서 먼저 뜬다).
 *   A. 지금 계획 퀄리티 올리기: 교통수단·좌석·숙소·식당 바꾸기, 경로 위 디저트 맛집
 *   B. 새 여행지 추가: 빈 시간과 동선(이동 시간)을 따져 끼워 넣을 수 있는 곳
 * 각 제안에 추가 비용과 남는 예산을 보여 주고, 고르면 일정에 바로 넣는다. 직접 넣고 싶으면 '직접 추가'.
 * 업그레이드 기준 %(일정 재설계와 같은 값) 안의 제안이 먼저 나온다.
 */
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { clockToMin, estimateTravel, isClosedAt, isClosedOn, offSeason, placesFor, stopForDay, toClock, type ItineraryItem, type Place } from '@travel-one/core';
import { useApp } from '../store';
import { useMemories } from '../memories';
import { detailTargets } from '../tripStops';
import { won } from '../format';
import { Button, Card, Chip, Row, Segmented, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { useModalInsets } from '../ui/modalInsets';
import { useUpgradeShare } from '../upgradeShare';

type Tab = 'quality' | 'place';
interface Idea {
  id: string;
  icon: string;
  title: string;
  detail: string;
  delta: number;
  apply: () => void;
}

const round100 = (n: number) => Math.round(n / 100) * 100;

export function LeftoverSuggest({ open, onClose, onManual }: { open: boolean; onClose: () => void; onManual: () => void }) {
  const inset = useModalInsets();
  const { ledger: l, forecast, refresh, showToast, version } = useApp();
  const { placesOf } = useMemories();
  const [share] = useUpgradeShare();
  const [tab, setTab] = useState<Tab>('quality');
  const remaining = Math.max(0, forecast.variance);
  const usable = Math.floor((remaining * share) / 100);

  const { quality, places } = useMemo(() => (open ? buildIdeas() : { quality: [], places: [] }), [open, version, l]); // eslint-disable-line react-hooks/exhaustive-deps

  function buildIdeas(): { quality: Idea[]; places: Idea[] } {
    const snap = placesOf(l.trip.tripId);
    const stops = l.trip.stops ?? [];
    const country = snap?.country ?? stops[0]?.country ?? '';
    const city = snap?.city ?? stops[0]?.city ?? '';
    const timeline = l.timeline();
    const travelers = Math.max(1, l.trip.members.length);
    const fromDay = Math.max(0, l.today);
    const upcoming = timeline.filter((i) => i.day >= fromDay && !i.isPaid && !i.isUserLocked);
    // 도시를 옮겨 다니는 여행이면 그날 있는 도시의 장소로 제안한다
    const cache = new Map<string, Place[]>();
    const poolOf = (d: number) => {
      const st = stopForDay(l.trip, d);
      const c = st?.city ?? city;
      const k = `${st?.country ?? country}/${c}`;
      if (!cache.has(k)) cache.set(k, c ? placesFor(st?.country ?? country, c) : []);
      return cache.get(k)!;
    };
    const used = new Set(timeline.map((i) => i.title));
    const isUsed = (p: Place) => [...used].some((t) => t.includes(p.name));
    const upd = (id: string, patch: Partial<ItineraryItem>, msg: string) => () => {
      const it = l.itinerary.find((x) => x.id === id);
      if (!it) return;
      l.updateItineraryItem(id, patch);
      refresh();
      showToast({ text: msg });
      onClose();
    };
    const add = (input: Parameters<typeof l.addItineraryItem>[0], msg: string) => () => {
      l.addItineraryItem(input);
      refresh();
      showToast({ text: msg });
      onClose();
    };
    const targetsOf = (d: number) => detailTargets(timeline, d, { country, city, snap });
    const stayOf = (t: ReturnType<typeof targetsOf>[number]) => {
      const a = clockToMin(t.stop.start);
      const b = clockToMin(t.stop.end);
      return a != null && b != null && b > a ? b - a : 60;
    };

    const quality: Idea[] = [];
    // 1) 교통수단: 오래 걸리는 대중교통 구간을 택시로
    const legs: Array<{ it: ItineraryItem; km: number; minutes: number; fare: number }> = [];
    for (let d = fromDay; d < l.trip.days; d++) {
      const ts = targetsOf(d);
      timeline
        .filter((i) => i.day === d)
        .forEach((it, k) => {
          const t = ts[k];
          if (!t || t.flight || it.isPaid || it.isUserLocked || !/^대중교통/.test(it.transport ?? '')) return;
          const tr = t.stop.travel ?? estimateTravel(t.from, t.stop, t.info ?? { transitFare: 2000 }, travelers);
          if (tr.km < 2) return;
          legs.push({ it, km: tr.km, minutes: tr.minutes, fare: tr.cost });
        });
    }
    legs
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, 2)
      .forEach(({ it, km, minutes, fare }) => {
        const taxiMin = Math.round(5 + (km / 30) * 60);
        const taxi = round100((3000 + km * 1200) / Math.min(4, travelers));
        const delta = Math.max(100, taxi - fare);
        quality.push({
          id: `taxi-${it.id}`,
          icon: '🚕',
          title: `교통수단 바꾸기: ${it.title}까지 택시로`,
          detail: `${it.day + 1}일차 · 대중교통 ${minutes}분 → 택시 약 ${taxiMin}분 (${minutes - taxiMin > 0 ? `${minutes - taxiMin}분 아껴요` : '편하게 가요'})`,
          delta,
          apply: upd(it.id, { transport: `택시 ${taxiMin}분`, estimatedCost: it.estimatedCost + delta }, '택시로 바꿨어요'),
        });
      });
    // 2) 좌석: 항공편 좌석 올리기
    upcoming
      .filter((i) => i.transport === '항공' && i.estimatedCost > 0 && !/프리미엄|비즈니스/.test(i.title))
      .slice(0, 1)
      .forEach((it) => {
        const delta = round100(it.estimatedCost * 0.45);
        quality.push({
          id: `seat-${it.id}`,
          icon: '💺',
          title: '교통 좌석 올리기: 프리미엄 이코노미',
          detail: `${it.title} · 다리 공간이 넓고 수하물이 늘어요 (1인 기준 예상)`,
          delta,
          apply: upd(it.id, { title: `${it.title} (프리미엄 이코노미)`, estimatedCost: it.estimatedCost + delta }, '좌석을 올렸어요'),
        });
      });
    // 3) 숙소: 객실·호텔 한 단계 위로
    upcoming
      .filter((i) => i.category === '숙박' && i.estimatedCost > 0 && !/업그레이드/.test(i.title))
      .slice(0, 1)
      .forEach((it) => {
        const delta = round100(it.estimatedCost * 0.3);
        quality.push({
          id: `room-${it.id}`,
          icon: '🏨',
          title: '숙소 바꾸기: 전망 좋은 상급 객실',
          detail: `${it.title} · 같은 호텔 상급 객실 또는 평점 높은 근처 호텔 (1인 기준 예상)`,
          delta,
          apply: upd(it.id, { title: `${it.title} · 객실 업그레이드`, estimatedCost: it.estimatedCost + delta }, '숙소를 올렸어요'),
        });
      });
    // 4) 식당: 평점 높은 맛집으로
    const pickedFood = new Set<string>();
    upcoming
      .filter((i) => i.category === '식비')
      .slice(0, 2)
      .forEach((it) => {
        const p = poolOf(it.day).filter((x) => x.kind === 'food' && !isUsed(x) && !pickedFood.has(x.id)).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.cost - a.cost)[0];
        if (p) pickedFood.add(p.id);
        if (!p) return;
        const prefix = /^(점심|저녁|간식) · /.exec(it.title)?.[0] ?? '';
        const delta = Math.max(1000, p.cost - it.estimatedCost);
        quality.push({
          id: `food-${it.id}`,
          icon: p.emoji,
          title: `식당 바꾸기: ${p.name}${p.rating ? ` ★${p.rating}` : ''}`,
          detail: `${it.day + 1}일차 ${it.time ?? ''} ${it.title} 대신 · ${p.note ?? p.area}`,
          delta,
          apply: upd(it.id, { title: `${prefix}${p.name}`, estimatedCost: it.estimatedCost + delta, place: p.area }, '식당을 바꿨어요'),
        });
      });
    // 5) 경로 위 디저트 맛집
    {
      let best: { p: Place; d: number; at: number; travel: number; after: string } | null = null;
      for (let d = fromDay; d < l.trip.days && !best; d++) {
        const cafes = poolOf(d).filter((p) => p.kind === 'cafe' && !isUsed(p));
        if (!cafes.length) continue;
        const ts = targetsOf(d);
        ts.forEach((t, k) => {
          if (best || t.flight || t.stop.kind === 'hotel') return;
          const start = clockToMin(t.stop.start);
          if (start == null) return;
          const near = [...cafes].sort((a, b) => estimateTravel(t.stop, a, { transitFare: 0 }).km - estimateTravel(t.stop, b, { transitFare: 0 }).km)[0];
          const tr = estimateTravel(t.stop, near, t.info ?? { transitFare: 2000 }, travelers);
          const at = start + stayOf(t) + tr.minutes;
          if (tr.km <= 2 && at < 21 * 60) best = { p: near, d, at, travel: tr.minutes, after: ts[k].stop.name };
        });
      }
      if (best) {
        const b = best as { p: Place; d: number; at: number; travel: number; after: string };
        quality.push({
          id: `dessert-${b.p.id}`,
          icon: '🍰',
          title: `경로 위 디저트 맛집: ${b.p.name}`,
          detail: `${b.d + 1}일차 ${toClock(b.at)} · ${b.after}에서 ${b.travel}분 · ${b.p.note ?? b.p.area}`,
          delta: b.p.cost,
          apply: add({ day: b.d, title: `간식 · ${b.p.name}`, category: '식비', estimatedCost: b.p.cost, time: toClock(b.at), place: b.p.area, transport: `도보 ${b.travel}분` }, '디저트 맛집을 넣었어요'),
        });
      }
    }

    // B) 새 여행지: 빈 시간과 이동 시간을 따져 끼워 넣기
    const places: Idea[] = [];
    const taken = new Set<string>();
    const spotsOf = (d: number) => poolOf(d).filter((p) => !['food', 'cafe'].includes(p.kind) && !isUsed(p));
    const all = [...new Map(Array.from({ length: Math.max(0, l.trip.days - fromDay) }, (_, n) => spotsOf(fromDay + n)).flat().map((p) => [p.id, p])).values()].sort((a, b) => b.popularity - a.popularity);
    for (const p of all) {
      if (places.length >= 6) break;
      for (let d = fromDay; d < l.trip.days; d++) {
        if (!spotsOf(d).some((x) => x.id === p.id)) continue;
        // 그날 쉬거나 철이 안 맞는 곳은 권하지 않는다
        if (isClosedOn(p, l.dayIso(d)) || offSeason(p, l.dayIso(d))) continue;
        const ts = targetsOf(d).filter((t) => !t.flight && clockToMin(t.stop.start) != null);
        const hotel = targetsOf(d)[0]?.hotel ?? null;
        const slots: Array<{ from: { lat: number; lng: number; name: string }; free: number; until: number; next?: { lat: number; lng: number } }> = [];
        ts.forEach((t, k) => {
          const end = clockToMin(t.stop.start)! + stayOf(t);
          const nx = ts[k + 1];
          slots.push({ from: t.stop, free: end, until: nx ? clockToMin(nx.stop.start)! : 21 * 60, next: nx?.stop ?? hotel ?? undefined });
        });
        if (!ts.length && hotel) slots.push({ from: hotel, free: 10 * 60, until: 20 * 60, next: hotel });
        const info = ts[0]?.info ?? { transitFare: 2000 };
        for (const sl of slots) {
          const key = `${d}-${sl.free}`;
          if (taken.has(key)) continue;
          const go = estimateTravel(sl.from, p, info, travelers);
          const back = sl.next ? estimateTravel(p, sl.next, info, travelers) : { minutes: 0 };
          const at = sl.free + go.minutes;
          if (at + p.durationMin + back.minutes > sl.until || isClosedAt(p.hours ?? p.hoursGuess, at, p.durationMin)) continue;
          taken.add(key);
          places.push({
            id: `place-${p.id}`,
            icon: p.emoji,
            title: p.name,
            detail: `${d + 1}일차 ${toClock(at)}~${toClock(at + p.durationMin)} · ${sl.from.name}에서 ${go.mode} ${go.minutes}분 · 빈 시간 ${sl.until - sl.free}분${p.hours ? ` · 🕘 ${p.hours}` : ''}`,
            delta: p.cost + go.cost,
            apply: add({ day: d, title: p.name, category: '관광', estimatedCost: p.cost + go.cost, time: toClock(at), place: p.area, transport: `${go.mode} ${go.minutes}분` }, `${p.name}을(를) ${d + 1}일차에 넣었어요`),
          });
          d = l.trip.days;
          break;
        }
      }
    }
    const order = (a: Idea, b: Idea) => Number(a.delta > usable) - Number(b.delta > usable) || a.delta - b.delta;
    return { quality: quality.sort(order), places: places.sort(order) };
  }

  const list = tab === 'quality' ? quality : places;
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }} testID="leftover-page">
        <Row style={{ paddingHorizontal: 16, paddingTop: 18 + inset.top, paddingBottom: 10, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line }}>
          <Text style={[s.h, { marginBottom: 0 }]}>남은 예산으로 무엇을 할까요?</Text>
          <Button small kind="ghost" title="닫기" onPress={onClose} testID="leftover-close" />
        </Row>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 + inset.bottom }}>
          <Card>
            <Row>
              <Sub>남을 것으로 보이는 예산</Sub>
              <Text style={[s.body, s.num, { fontSize: 20 }]}>{won(remaining)}</Text>
            </Row>
            <Row style={{ marginTop: 4 }}>
              <Sub style={{ flex: 1 }}>추천 기준 {share}% (일정 재설계에서 바꿀 수 있어요)</Sub>
              <Text style={[s.body, s.num, { color: C.accentInk }]}>{won(usable)}</Text>
            </Row>
            {remaining === 0 ? <Sub style={{ marginTop: 6, color: C.spent }}>지금은 남는 예산이 없어요. 제안을 넣으면 예산을 넘을 수 있어요.</Sub> : null}
          </Card>
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'quality', label: '지금 계획 퀄리티 올리기' },
              { value: 'place', label: '새 여행지 추가' },
            ]}
          />
          <Sub>{tab === 'quality' ? '교통수단·좌석·숙소·식당을 한 단계 올리거나, 가는 길에 있는 디저트 맛집을 넣어요.' : '일정 사이 빈 시간과 이동 시간을 따져, 영업 중에 들를 수 있는 곳만 골랐어요.'}</Sub>
          {list.length === 0 ? <Sub>{tab === 'quality' ? '올릴 만한 일정이 없어요.' : '끼워 넣을 빈 시간이 없어요. 직접 추가로 넣어 주세요.'}</Sub> : null}
          {list.map((x) => {
            const over = x.delta > usable;
            return (
              <Card key={x.id} testID={`idea-${x.id}`}>
                <Row style={{ alignItems: 'flex-start', gap: 10 }}>
                  <Text style={{ fontSize: 26 }}>{x.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontWeight: '800' }]}>{x.title}</Text>
                    <Sub>{x.detail}</Sub>
                    <Row style={{ justifyContent: 'flex-start', marginTop: 2 }}>
                      <Chip label={`+${won(x.delta)}`} tone={over ? 'warn' : 'ok'} />
                      <Chip label={`남는 예산 ${won(remaining)} → ${won(remaining - x.delta)}`} />
                      {over ? <Chip label={`기준 ${share}% 넘음`} tone="warn" /> : null}
                    </Row>
                  </View>
                </Row>
                <View style={{ marginTop: 8 }}>
                  <Button small title="이걸로 넣기" onPress={x.apply} testID={`idea-apply-${x.id}`} />
                </View>
              </Card>
            );
          })}
          <Pressable onPress={onManual} accessibilityRole="button" testID="leftover-manual" style={({ pressed }) => ({ padding: 14, borderRadius: C.radiusSm, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.accent, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
            <Text style={[s.body, { fontWeight: '800', color: C.accentInk }]}>✏️ 직접 추가</Text>
            <Sub>며칠째·몇 시·무엇을 직접 적어요</Sub>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}
