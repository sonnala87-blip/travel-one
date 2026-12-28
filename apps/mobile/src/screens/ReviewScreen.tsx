/** S-06 확인 필요 함 */
import { merchantLabel } from '@travel-one/core';
import React from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import { SOURCE_LABEL, dateLabel, money, timeLabel } from '../format';
import { Button, Card, Empty, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';

export function ReviewScreen() {
  const { ledger: l, refresh, showToast } = useApp();
  const nav = useNavigation<Nav>();
  const items = l.list({ needsReview: true });
  const off = l.trip.utcOffsetMinutes;

  return (
    <Screen>
      <Sub>자동 인식 신뢰도가 낮거나, 여행과 무관해 보이거나, 다른 결제와 겹쳐 보이는 결제예요. 확인 전에는 예산에 넣지 않아요.</Sub>
      {items.length === 0 ? <Empty text="확인할 결제가 없어요" /> : null}
      {items.filter((t) => !t.suspectedDuplicateOf).length > 1 ? (
        <Card testID="review-bulk">
          <Sub>겹치는 결제가 아닌 {items.filter((t) => !t.suspectedDuplicateOf).length}건을 한 번에 여행 지출로 넣을 수 있어요. 나중에 결제 상세에서 다시 뺄 수 있어요.</Sub>
          <View style={{ marginTop: 8 }}>
            <Button
              small
              title="겹치지 않는 결제 모두 여행에 포함"
              testID="review-bulk-confirm"
              onPress={() => {
                const ids = items.filter((t) => !t.suspectedDuplicateOf).map((t) => t.transactionId);
                ids.forEach((id) => l.confirm(id));
                showToast({ text: `${ids.length}건을 여행 지출로 넣었어요` });
                refresh();
              }}
            />
          </View>
        </Card>
      ) : null}
      {items.map((t) => {
        const dup = t.suspectedDuplicateOf ? l.find(t.suspectedDuplicateOf) : undefined;
        return (
          <Card key={t.transactionId} onPress={() => nav.navigate('TxDetail', { id: t.transactionId })} testID={`review-${t.transactionId}`}>
            <Row>
              <Text style={[s.body, { fontWeight: '700', flex: 1 }]}>{merchantLabel(l.merchantOf(t))}</Text>
              <Text style={[s.body, s.num]}>{money(t.originalAmount, t.originalCurrency)}</Text>
            </Row>
            <Sub>
              {SOURCE_LABEL[t.paymentSource]} · {dateLabel(t.transactionDate, off)} {timeLabel(t.transactionDate, off)}
            </Sub>
            <Text style={[s.body, { marginTop: 8, color: (C.dark ? '#f3c260' : '#8a5a00') }]}>{t.reviewReason}</Text>
            {dup ? <Sub>겹쳐 보이는 결제: {merchantLabel(l.merchantOf(dup))} {money(dup.originalAmount, dup.originalCurrency)}</Sub> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
              {dup ? (
                <>
                  <Button small title="같은 결제로 합치기" onPress={() => (l.mergeManually(dup.transactionId, t.transactionId), showToast({ text: '하나로 합쳤어요' }), refresh())} />
                  <Button small kind="secondary" title="따로 두기" onPress={() => (l.confirm(t.transactionId), refresh())} />
                </>
              ) : (
                <>
                  <Button small title="여행에 포함" onPress={() => (l.confirm(t.transactionId), refresh())} />
                  <Button small kind="secondary" title="제외" onPress={() => (l.exclude(t.transactionId), refresh())} />
                </>
              )}
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
