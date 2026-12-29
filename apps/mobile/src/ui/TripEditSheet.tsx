/**
 * 확정한 일정 수정 (Son 2026-12-27, A안: 큰 버튼 하나).
 *   안내(예약이 바뀌지는 않나요?) → 무엇을 바꿀지 → (일정 탭에서 고침) → 바뀐 내용 확인 → 다시 확정 / 되돌리기
 * 앱은 예약을 바꾸거나 취소하지 않는다. 예약한 일정과 달라지면 알려 주기만 한다.
 */
import React from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { affectedBookings, diffItinerary, type ItineraryChange, type ItineraryChangeKind, type ItineraryItem, type ItinerarySnapshot } from '@travel-one/core';
import { useBackHandler } from '../backNav';
import { won } from '../format';
import { Button, Chip, Ico, Row, Sub, s } from './kit';
import { C } from './theme';
import { useModalInsets } from './modalInsets';

export type EditStep = 'notice' | 'menu' | 'review';

const KIND: Record<ItineraryChangeKind, string> = { added: '넣음', removed: '뺌', cost: '비용', time: '시각', moved: '날짜', detail: '내용' };

function describe(c: ItineraryChange): string {
  const { before: b, after: a } = c;
  if (!b) return `${a!.day + 1}일차 ${a!.time ?? ''}${a!.estimatedCost ? ` · ${won(a!.estimatedCost)}` : ''}`;
  if (!a) return `${b.day + 1}일차 ${b.time ?? ''}${b.estimatedCost ? ` · ${won(b.estimatedCost)} 줄어요` : ''}`;
  const out: string[] = [];
  if (c.kinds.includes('moved')) out.push(`${b.day + 1}일차 → ${a.day + 1}일차`);
  if (c.kinds.includes('time')) out.push(`${b.time ?? '시각 없음'} → ${a.time ?? '시각 없음'}`);
  if (c.kinds.includes('cost')) out.push(`${won(b.estimatedCost)} → ${won(a.estimatedCost)}`);
  if (c.kinds.includes('detail') && a.title !== b.title) out.push(`전: ${b.title}`);
  return out.join(' · ') || '장소나 종류를 고쳤어요';
}

function Box({ children, warn, testID }: { children: React.ReactNode; warn?: boolean; testID?: string }) {
  return (
    <View testID={testID} style={{ marginTop: 8, padding: 12, borderRadius: C.radiusSm, borderWidth: 1.5, borderColor: warn ? C.scheduled : C.line, backgroundColor: warn ? C.reviewBg : C.card }}>
      {children}
    </View>
  );
}

function Option({ icon, title, sub, onPress, testID }: { icon: string; title: string; sub: string; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 8, borderRadius: C.radiusSm, borderWidth: 1.5, borderColor: C.line, backgroundColor: pressed ? C.tint : C.card })}>
      <Ico name={icon} size={24} color={C.accentInk} />
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontWeight: '800', fontSize: 16 }]}>{title}</Text>
        <Sub>{sub}</Sub>
      </View>
      <Text style={{ color: C.accentInk, fontWeight: '900', fontSize: 18 }}>›</Text>
    </Pressable>
  );
}

export function TripEditSheet({
  step,
  booked,
  before,
  after,
  bookedIds,
  onClose,
  onStart,
  onRoute,
  onDates,
  onReplan,
  onConfirm,
  onRevert,
}: {
  step: EditStep | null;
  /** '예약 완료'로 표시한 일정. */
  booked: ItineraryItem[];
  before?: ItinerarySnapshot;
  after: ItinerarySnapshot;
  bookedIds: string[];
  onClose: () => void;
  onStart: () => void;
  onRoute: () => void;
  onDates: () => void;
  onReplan: () => void;
  onConfirm: () => void;
  onRevert: () => void;
}) {
  const inset = useModalInsets();
  useBackHandler(!!step, onClose);
  if (!step) return null;
  const diff = before ? diffItinerary(before, after) : null;
  const hit = diff && before ? affectedBookings(diff, before, bookedIds) : [];
  const count = diff ? diff.changes.length + (diff.dates ? 1 : 0) + (diff.cities ? 1 : 0) : 0;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityLabel="닫기" />
      <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 18 + inset.bottom, maxHeight: '88%' }} testID={`trip-edit-${step}`}>
        {step === 'notice' ? (
          <ScrollView>
            <Text style={[s.body, { fontWeight: '900', fontSize: 21, lineHeight: 29 }]} testID="trip-edit-warning">
              예약이 바뀌지는 않나요? 꼭 확인해주세요!
            </Text>
            <Sub style={{ marginTop: 8 }}>
              {booked.length ? '이미 예약한 일정이 있어요. ' : ''}여기서 일정을 고쳐도 예약은 바뀌거나 취소되지 않아요. 예약을 바꾸려면 예약한 사이트에서 직접 바꿔야 해요.
            </Sub>
            {booked.map((i) => (
              <Box key={i.id}>
                <Row style={{ gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.body, { fontWeight: '800' }]}>{i.title}</Text>
                    <Sub>
                      {i.day + 1}일차 {i.time ?? ''}
                    </Sub>
                  </View>
                  <Chip label="예약 완료" tone="ok" />
                </Row>
              </Box>
            ))}
            {booked.length ? null : (
              <Box>
                <Sub>앱에 ‘예약 완료’로 표시한 일정은 아직 없어요. 앱 밖에서 예약한 게 있으면 날짜와 시간을 확인해 주세요.</Sub>
              </Box>
            )}
            <View style={{ gap: 8, marginTop: 16 }}>
              <Button title="확인했어요, 수정할게요" onPress={onStart} testID="trip-edit-start" />
              <Button kind="secondary" title="그만두기" onPress={onClose} testID="trip-edit-stop" />
            </View>
          </ScrollView>
        ) : null}

        {step === 'menu' ? (
          <ScrollView>
            <Text style={[s.body, { fontWeight: '900', fontSize: 21 }]}>무엇을 바꿀까요?</Text>
            <Sub style={{ marginTop: 4 }}>다시 확정하기 전까지는 언제든 처음 일정으로 되돌릴 수 있어요.</Sub>
            <Option icon="🗺️" title="경로·비용" sub="장소 넣기와 빼기, 순서와 시각, 예상 비용" onPress={onRoute} testID="trip-edit-route" />
            <Option icon="📅" title="날짜·도시·함께 가는 사람" sub="출발일, 기간, 들르는 도시, 동행자" onPress={onDates} testID="trip-edit-dates" />
            <Option icon="✈️" title="항공·호텔·코스 다시 고르기" sub={booked.length ? '예약한 일정은 남겨 두고 나머지를 새로 짜요' : '처음부터 새로 짜요'} onPress={onReplan} testID="trip-edit-replan" />
            <View style={{ marginTop: 14 }}>
              <Button kind="secondary" title="닫기" onPress={onClose} />
            </View>
          </ScrollView>
        ) : null}

        {step === 'review' && diff ? (
          <>
            <Text style={[s.body, { fontWeight: '900', fontSize: 21 }]} testID="trip-edit-count">
              {count ? `바뀐 곳 ${count}개` : '바뀐 내용이 없어요'}
            </Text>
            <ScrollView style={{ marginTop: 4 }}>
              {hit.length ? (
                <Box warn testID="trip-edit-affected">
                  <Text style={[s.body, { fontWeight: '900' }]}>예약한 일정과 달라졌어요</Text>
                  <Sub>{hit.map((i) => i.title).join(', ')}</Sub>
                  <Sub style={{ marginTop: 4 }}>예약은 그대로 남아 있어요. 예약한 사이트에서 날짜와 시간을 바꾸거나 취소해 주세요.</Sub>
                </Box>
              ) : null}
              {diff.dates ? (
                <Box>
                  <Text style={[s.body, { fontWeight: '800' }]}>여행 날짜</Text>
                  <Sub>
                    {diff.dates[0]} → {diff.dates[1]}
                  </Sub>
                </Box>
              ) : null}
              {diff.cities ? (
                <Box>
                  <Text style={[s.body, { fontWeight: '800' }]}>도시</Text>
                  <Sub>
                    {diff.cities[0] || '없음'} → {diff.cities[1] || '없음'}
                  </Sub>
                </Box>
              ) : null}
              {diff.changes.map((c) => (
                <Box key={`${c.id}-${c.kinds[0]}`}>
                  <Row style={{ gap: 8, justifyContent: 'flex-start', alignItems: 'flex-start' }}>
                    <Chip label={KIND[c.kinds[0]]} tone={c.kinds[0] === 'removed' ? 'warn' : c.kinds[0] === 'added' ? 'ok' : 'review'} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.body, { fontWeight: '700' }, c.kinds[0] === 'removed' && { textDecorationLine: 'line-through', color: C.mute }]}>{c.title}</Text>
                      <Sub>{describe(c)}</Sub>
                    </View>
                  </Row>
                </Box>
              ))}
            </ScrollView>
            <Row style={{ marginTop: 12 }}>
              <Sub>아직 안 낸 비용 (1인)</Sub>
              <Text style={[s.body, s.num, { fontWeight: '800' }]}>
                {diff.costBefore === diff.costAfter ? won(diff.costAfter) : `${won(diff.costBefore)} → ${won(diff.costAfter)}`}
              </Text>
            </Row>
            <View style={{ gap: 8, marginTop: 12 }}>
              <Button title={count ? '이대로 다시 확정' : '수정 끝내기'} onPress={onConfirm} testID="trip-edit-confirm" />
              {count ? <Button kind="secondary" title="처음 일정으로 되돌리기" onPress={onRevert} testID="trip-edit-revert" /> : null}
              <Button kind="ghost" title="더 고치기" onPress={onClose} testID="trip-edit-more" />
            </View>
          </>
        ) : null}
      </View>
    </Modal>
  );
}
