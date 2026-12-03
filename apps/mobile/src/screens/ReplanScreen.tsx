/** S-08 일정 재설계 제안 */
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ApprovalRequiredError, type ReplanChange } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Banner, Button, Card, Empty, H, Row, Screen, Segmented, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';

type Mode = 'save' | 'upgrade';

export function ReplanScreen() {
  const { ledger: l, replanner, forecast, version, refresh, showToast } = useApp();
  const [mode, setMode] = useState<Mode>(forecast.state === 'saving' ? 'upgrade' : 'save');
  const [optIn, setOptIn] = useState(replanner.upgradeOptIn);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<ReplanChange[] | null>(null);

  const proposal = useMemo(() => {
    replanner.upgradeOptIn = optIn;
    if (mode === 'upgrade' && !optIn) return null;
    return replanner.propose(l, mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l, version, mode, optIn]);

  useEffect(() => {
    setPicked(new Set(proposal?.changes.filter((c) => c.picked).map((c) => c.itemId) ?? []));
    setConfirming(null);
  }, [proposal]);

  const toggle = (id: string) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const apply = (approved = false) => {
    if (!proposal) return;
    try {
      const changed = replanner.apply(l, proposal, [...picked], { approvedBookingChanges: approved });
      setConfirming(null);
      refresh();
      showToast({ text: `일정 ${changed.length}건을 바꿨어요` });
    } catch (e) {
      if (e instanceof ApprovalRequiredError) setConfirming(e.items);
      else throw e;
    }
  };

  const total = proposal?.changes.filter((c) => picked.has(c.itemId)).reduce((a, c) => a + c.delta, 0) ?? 0;
  const days = [...new Set(l.itinerary.filter((i) => i.day >= l.today).map((i) => i.day))].sort();

  return (
    <Screen>
      <Segmented<Mode>
        value={mode}
        onChange={setMode}
        options={[
          { value: 'save', label: '절약형' },
          { value: 'upgrade', label: '업그레이드형' },
        ]}
      />
      {mode === 'save' ? (
        forecast.state === 'over' ? (
          <Banner text={`예상 초과 ${won(-forecast.variance)} · 아래 대안으로 줄일 수 있어요`} />
        ) : (
          <Banner tone="ok" text="지금은 예산 안이에요. 미리 아낄 수 있는 대안을 보여드려요" />
        )
      ) : (
        <Card>
          <Toggle label="예산이 남으면 업그레이드 추천 받기" hint="남을 것으로 보이는 금액의 70% 안에서만 제안해요" value={optIn} onChange={setOptIn} />
          {optIn && forecast.state !== 'saving' ? <Sub>지금은 남는 예산이 없어 업그레이드를 제안하지 않아요.</Sub> : null}
        </Card>
      )}

      {proposal && proposal.changes.length === 0 ? <Empty text="바꿀 수 있는 일정이 없어요" /> : null}
      {proposal
        ? days.map((d) => {
            const items = l.itinerary.filter((i) => i.day === d);
            return (
              <Card key={d}>
                <H>
                  {d + 1}일차 · {l.dayIso(d).slice(5).replace('-', '/')}
                </H>
                {items.map((it) => {
                  const ch = proposal.changes.find((c) => c.itemId === it.id);
                  const locked = it.isPaid || it.isUserLocked;
                  return (
                    <Pressable key={it.id} disabled={!ch} onPress={() => ch && toggle(it.id)} style={[s.item, { alignItems: 'flex-start' }]} accessibilityRole={ch ? 'checkbox' : undefined} accessibilityState={ch ? { checked: picked.has(it.id) } : undefined}>
                      <Text style={[s.icon, { fontSize: 18 }]}>{locked ? '🔒' : ch ? (picked.has(it.id) ? '☑️' : '⬜️') : '·'}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.body, ch && picked.has(it.id) && { textDecorationLine: 'line-through', color: C.mute }]}>{it.title}</Text>
                        {ch ? (
                          <Text style={[s.body, { fontWeight: '700' }]}>→ {ch.to}</Text>
                        ) : (
                          <Sub>{it.isPaid ? '결제 완료 · 바꾸지 않아요' : it.isUserLocked ? '고정한 일정 · 바꾸지 않아요' : it.original ? `변경됨 (원래 ${it.original.title})` : '대안 없음'}</Sub>
                        )}
                        {ch?.requiresBookingChange ? <Sub style={{ color: (C.dark ? '#f3c260' : '#8a5a00') }}>예약 변경·추가 결제 필요 · 승인 후 적용</Sub> : null}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Sub>{won(it.estimatedCost)}</Sub>
                        {ch ? <Text style={[s.body, s.num, { color: ch.delta < 0 ? C.free : C.spent }]}>{ch.delta < 0 ? '' : '+'}{won(ch.delta)}</Text> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </Card>
            );
          })
        : null}

      {confirming ? (
        <Card style={{ borderColor: C.scheduled, borderWidth: 1 }}>
          <H>예약 변경이 필요해요</H>
          {confirming.map((c) => (
            <Text key={c.itemId} style={s.body}>
              • {c.from} → {c.to}
            </Text>
          ))}
          <Sub style={{ marginTop: 6 }}>앱이 예약을 바꾸거나 결제하지 않아요. 승인하면 일정에 반영하고, 실제 변경은 해당 사이트에서 직접 하세요.</Sub>
          <Row style={{ gap: 8, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Button kind="secondary" title="취소" onPress={() => setConfirming(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="승인하고 적용" onPress={() => apply(true)} />
            </View>
          </Row>
        </Card>
      ) : proposal && proposal.changes.length ? (
        <>
          <Row>
            <Sub>선택 {picked.size}건</Sub>
            <Text style={[s.body, s.num, { color: total <= 0 ? C.free : C.spent }]}>
              {total <= 0 ? '절감 ' : '추가 '}
              {won(Math.abs(total))}
            </Text>
          </Row>
          <Button title="선택 적용" onPress={() => apply(false)} disabled={!picked.size} testID="apply-replan" />
        </>
      ) : null}
    </Screen>
  );
}
