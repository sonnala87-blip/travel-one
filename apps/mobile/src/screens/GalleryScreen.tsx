/** 내 갤러리: 여행하며 올린 사진·동영상을 여행(일정)별로 모아 본다. */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useMemories } from '../memories';
import { useApp } from '../store';
import { Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';
import { MediaGrid, MediaViewer, type ShownMedia } from '../ui/MediaGrid';
import { range } from './MyTripsScreen';

type Go = (name: string, params?: object) => void;

export function GalleryScreen() {
  const { allMemories, recordOf, uriOf, records, addSampleRecord } = useMemories();
  const { trips } = useApp();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const [view, setView] = useState<{ items: ShownMedia[]; i: number } | null>(null);

  // 여행별로 묶기 (최근 여행 먼저)
  const groups = new Map<string, ShownMedia[]>();
  for (const m of allMemories) for (const x of m.media) groups.set(m.tripId, [...(groups.get(m.tripId) ?? []), { media: x, uri: uriOf(x) }]);
  const ids = [...groups.keys()].sort((a, b) => (recordOf(b)?.startDate ?? '').localeCompare(recordOf(a)?.startDate ?? ''));
  const total = [...groups.values()].reduce((a, l) => a + l.length, 0);

  return (
    <Screen>
      <Card>
        <Row>
          <H>여행별 사진·동영상</H>
          <Sub>{total}개</Sub>
        </Row>
        <Sub>지나간 추억의 Memory에 올린 사진·동영상이 여기 모여요. 사진은 이 휴대폰에만 저장돼요.</Sub>
      </Card>
      {ids.map((id) => {
        const r = recordOf(id);
        const items = groups.get(id)!;
        const name = r?.name ?? trips.find((t) => t.id === id)?.name ?? '여행';
        return (
          <Card key={id} testID={`gallery-${id}`}>
            <Row style={{ marginBottom: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontWeight: '800' }]}>{name}</Text>
                {r ? <Sub>{range(r.startDate, r.days)}</Sub> : null}
              </View>
              {r ? <Button small kind="ghost" title="추억 보기 ›" onPress={() => go('PastTrip', { id })} /> : null}
            </Row>
            <MediaGrid items={items} onOpen={(i) => setView({ items, i })} testID={`gallery-media-${id}`} />
          </Card>
        );
      })}
      {!ids.length ? (
        <Card>
          <Text style={{ fontSize: 34, textAlign: 'center' }}>🖼️</Text>
          <Text style={[s.body, { fontWeight: '800', textAlign: 'center', marginTop: 6 }]}>아직 올린 사진·동영상이 없어요</Text>
          <Sub style={{ textAlign: 'center', marginTop: 4 }}>내 일정 관리 → 지나간 추억에서 여행을 골라 Memory에 사진·동영상을 올려 보세요.</Sub>
          <View style={{ marginTop: 12, gap: 8 }}>
            <Button title="지나간 추억으로 가기" onPress={() => go('MyTrips', { seg: 'past' })} testID="gallery-go-past" />
            {!records.length ? <Button kind="secondary" title="체험용 지난 여행 기록 넣기" onPress={addSampleRecord} /> : null}
          </View>
        </Card>
      ) : null}
      <MediaViewer items={view?.items ?? []} index={view ? view.i : null} onClose={() => setView(null)} />
    </Screen>
  );
}
