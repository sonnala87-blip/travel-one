/**
 * 여행 더보기(⋯): 누르면 수정·삭제 메뉴. 삭제는 한 번 더 확인한 뒤에 지운다.
 * 수정은 여행 정보 화면(지금 보는 여행 기준)으로 간다.
 */
import React, { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import { Button, Row, Sub, s } from './kit';
import { C } from './theme';

type Go = (name: string, params?: object) => void;

export function TripMenu({ tripId, tripName, light, onDeleted, testID = 'trip-more' }: { tripId: string; tripName: string; /** 사진 위처럼 어두운 바탕이면 흰 점 */ light?: boolean; onDeleted?: () => void; testID?: string }) {
  const { activeTripId, switchTrip, deleteTrip } = useApp();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const [mode, setMode] = useState<null | 'menu' | 'delete'>(null);
  const close = () => setMode(null);

  const item = (label: string, onPress: () => void, id: string, danger?: boolean) => (
    <Pressable onPress={onPress} accessibilityRole="button" testID={id} style={({ pressed }) => ({ paddingVertical: 14, paddingHorizontal: 16, backgroundColor: pressed ? C.soft2 : C.card })}>
      <Text style={[s.body, { fontWeight: '700' }, danger && { color: C.spent }]}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <Pressable
        onPress={() => setMode('menu')}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="여행 더보기"
        testID={testID}
        style={({ pressed }) => ({ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={{ fontSize: 20, fontWeight: '900', letterSpacing: 1, color: light ? '#fff' : C.mute }}>⋯</Text>
      </Pressable>
      <Modal visible={!!mode} transparent animationType="fade" onRequestClose={close}>
        <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 24 }} accessibilityLabel="닫기">
          <Pressable onPress={() => {}} style={{ backgroundColor: C.card, borderRadius: C.radius, overflow: 'hidden', maxWidth: 420, width: '100%', alignSelf: 'center' }} testID={`${testID}-sheet`}>
            {mode === 'menu' ? (
              <View>
                <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 }}>
                  <Sub>{tripName}</Sub>
                </View>
                {item(
                  '✏️ 수정',
                  () => {
                    close();
                    if (activeTripId !== tripId) switchTrip(tripId);
                    go('TripSetup', { edit: true });
                  },
                  `${testID}-edit`,
                )}
                <View style={{ height: 1, backgroundColor: C.line }} />
                {item('🗑️ 삭제', () => setMode('delete'), `${testID}-delete`, true)}
              </View>
            ) : (
              <View style={{ padding: 16, gap: 8 }} testID={`${testID}-confirm`}>
                <Text style={[s.body, { fontWeight: '800' }]}>'{tripName}' 여행을 지울까요?</Text>
                <Sub>일정·예산·결제 기록까지 이 기기에서 지워지고 되돌릴 수 없어요.</Sub>
                <Row style={{ gap: 8, marginTop: 4 }}>
                  <View style={{ flex: 1 }}>
                    <Button small kind="ghost" title="취소" onPress={close} testID={`${testID}-cancel`} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      small
                      kind="danger"
                      title="삭제"
                      onPress={() => {
                        close();
                        deleteTrip(tripId);
                        onDeleted?.();
                      }}
                      testID={`${testID}-ok`}
                    />
                  </View>
                </Row>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
