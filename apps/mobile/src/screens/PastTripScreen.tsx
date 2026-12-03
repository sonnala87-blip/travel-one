/**
 * 지나간 여행 하나: 일정 기록(고칠 수 없음), Memory(글·사진·동영상), 기록 지우기.
 */
import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { placeNameOf, recordChanges } from '@travel-one/core';
import { pickMemoryMedia, useMemories, type PickedMedia } from '../memories';
import { useApp } from '../store';
import { useRecaps } from '../recaps';
import { Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { CoachSpot } from '../ui/Coach';
import { MediaGrid, MediaTile, MediaViewer, type ShownMedia } from '../ui/MediaGrid';
import type { RootStack } from '../navigation';
import { DayList, range } from './MyTripsScreen';

export function PastTripScreen() {
  const { params } = useRoute<RouteProp<RootStack, 'PastTrip'>>();
  const nav = useNavigation();
  const { recordOf, memoriesOf, addMemory, deleteMemory, deleteRecord, uriOf, placesOf } = useMemories();
  const { showToast } = useApp();
  const { recapOf } = useRecaps();
  const r = recordOf(params.id);
  const recap = r ? recapOf(r.tripId) : undefined;
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<PickedMedia[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [view, setView] = useState<{ items: ShownMedia[]; i: number } | null>(null);
  const [confirmMem, setConfirmMem] = useState<string | null>(null);

  React.useEffect(() => {
    if (r) nav.setOptions({ title: r.name });
  }, [nav, r]);

  if (!r)
    return (
      <Screen>
        <Card>
          <H>기록이 없어요</H>
          <Sub>지워졌거나 아직 기록되지 않은 여행이에요.</Sub>
        </Card>
      </Screen>
    );

  const ch = recordChanges(r);
  const added = new Set(ch.added);
  const mems = memoriesOf(r.tripId);

  const pick = async () => {
    try {
      const list = await pickMemoryMedia();
      if (list.length) setPicked((p) => [...p, ...list].slice(0, 20));
    } catch (e) {
      showToast({ text: (e as Error).message });
    }
  };
  const save = async () => {
    if (!text.trim() && !picked.length) return;
    setBusy(true);
    try {
      await addMemory(r.tripId, text, picked);
      setText('');
      setPicked([]);
    } catch (e) {
      showToast({ text: `저장하지 못했어요: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Text style={[s.body, { fontWeight: '800', fontSize: 18 }]}>{r.name}</Text>
        <Sub>
          {range(r.startDate, r.days)}
          {r.city ? ` · ${r.city}` : ''}
        </Sub>
        <Sub style={{ marginTop: 4 }}>🔒 다녀온 여행의 일정 기록이라 고칠 수 없어요. 다음 여행 계획에 참고돼요.</Sub>
        <View style={{ marginTop: 10 }}>
          <Button kind={recap?.completed ? 'secondary' : 'primary'} title={recap?.completed ? '🧭 여행 돌아보기 다시 고치기' : recap ? '🧭 여행 돌아보기 이어서 하기' : '🧭 여행 돌아보기'} onPress={() => (nav.navigate as unknown as (n: string, p: object) => void)('Recap', { id: r.tripId })} testID="past-recap" />
        </View>
      </Card>

      <CoachSpot id="memory">
        <Card testID="memory-new">
          <H>Memory 남기기</H>
          <TextInput value={text} onChangeText={setText} placeholder="그날의 기억을 적어 보세요" placeholderTextColor="#9aa3ae" multiline style={[s.input, { minHeight: 80, textAlignVertical: 'top', marginTop: 8 }]} testID="memory-text" />
          {picked.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {picked.map((p, i) => (
                <MediaTile key={i} item={{ media: { id: String(i), kind: p.kind }, uri: p.uri }} size={64} onPress={() => setPicked((l) => l.filter((_, k) => k !== i))} />
              ))}
              <Sub style={{ alignSelf: 'center' }}>누르면 빼요</Sub>
            </View>
          ) : null}
          <Row style={{ gap: 8, marginTop: 10 }}>
            <View style={{ flex: 1 }}>
              <Button small kind="secondary" title="📷 사진·동영상 추가" onPress={pick} testID="memory-pick" />
            </View>
            <View style={{ flex: 1 }}>
              <Button small title={busy ? '저장 중…' : '저장'} onPress={save} disabled={busy || (!text.trim() && !picked.length)} testID="memory-save" />
            </View>
          </Row>
        </Card>
      </CoachSpot>

      {mems.map((m) => {
        const items = m.media.map((x) => ({ media: x, uri: uriOf(x) }));
        return (
          <Card key={m.id} testID={`memory-${m.id}`}>
            <Row>
              <Sub>{new Date(m.createdAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })}</Sub>
              {confirmMem === m.id ? (
                <Row style={{ gap: 6 }}>
                  <Button small kind="danger" title="지우기" onPress={() => (deleteMemory(m.id), setConfirmMem(null))} />
                  <Button small kind="ghost" title="취소" onPress={() => setConfirmMem(null)} />
                </Row>
              ) : (
                <Button small kind="ghost" title="지우기" onPress={() => setConfirmMem(m.id)} />
              )}
            </Row>
            {m.text ? <Text style={[s.body, { marginTop: 6, lineHeight: 22 }]}>{m.text}</Text> : null}
            {items.length ? (
              <View style={{ marginTop: 8 }}>
                <MediaGrid items={items} onOpen={(i) => setView({ items, i })} testID={`memory-media-${m.id}`} />
              </View>
            ) : null}
          </Card>
        );
      })}

      <CoachSpot id="schedule">
        <Card testID="record-schedule">
          <H>일정 기록</H>
          {r.planned ? (
            <Sub>
              앱이 짜 준 일정에서 직접 넣은 곳 {ch.added.length}곳, 뺀 곳 {ch.removed.length}곳
              {ch.removed.length ? ` (뺀 곳: ${ch.removed.join(', ')})` : ''}
            </Sub>
          ) : (
            <Sub>직접 만든 일정이에요.</Sub>
          )}
          <DayList items={r.final} startDate={r.startDate} days={r.days} mark={(i) => (added.has(placeNameOf(i.title)) ? '직접 넣음' : null)} place={{ country: r.country, city: r.city, snap: placesOf(r.tripId) }} />
        </Card>
      </CoachSpot>

      <CoachSpot id="delete">
        <Card>
          {confirm ? (
            <View style={{ gap: 8 }}>
              <Text style={[s.body, { color: C.spent, fontWeight: '700' }]}>이 여행 기록과 추억(사진·동영상 포함)을 지울까요? 되돌릴 수 없어요.</Text>
              <Row style={{ gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button kind="danger" title="지우기" onPress={() => (deleteRecord(r.tripId), nav.goBack())} testID="record-delete-confirm" />
                </View>
                <View style={{ flex: 1 }}>
                  <Button kind="ghost" title="취소" onPress={() => setConfirm(false)} />
                </View>
              </Row>
            </View>
          ) : (
            <Button kind="ghost" title="이 여행 기록 지우기" onPress={() => setConfirm(true)} testID="record-delete" />
          )}
        </Card>
      </CoachSpot>
      <MediaViewer items={view?.items ?? []} index={view ? view.i : null} onClose={() => setView(null)} />
    </Screen>
  );
}
