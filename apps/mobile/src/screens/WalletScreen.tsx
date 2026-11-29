/** S-07 지갑 (현금·교통카드) */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { ASSET_MOVEMENT_TYPES, toMajor, toMinor } from '@travel-one/core';
import { useApp } from '../store';
import { TYPE_LABEL, dateLabel, money, won } from '../format';
import { Button, Card, Empty, Field, H, ListItem, Row, Screen, Sub, s } from '../ui/kit';

export function WalletScreen() {
  const { ledger: l, refresh, showToast } = useApp();
  const wallets = l.wallets.list();
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const [actual, setActual] = useState('');
  const moves = l.list().filter((t) => ASSET_MOVEMENT_TYPES.includes(t.transactionType));

  const apply = (id: string) => {
    const w = l.wallets.wallets.get(id)!;
    const target = toMinor(Number(actual.replace(/[^\d.]/g, '')) || 0, w.currency);
    const diff = target - w.balance;
    const t = l.adjustWallet(id, target);
    setAdjusting(null);
    setActual('');
    refresh();
    showToast({ text: t ? `차액 ${money(-diff, w.currency)}을 ‘미분류 현금 지출’로 등록했어요` : `잔액을 ${money(target, w.currency)}로 맞췄어요` });
  };

  return (
    <Screen>
      {wallets.length === 0 ? <Empty text="환전하거나 교통카드를 충전하면 지갑이 생겨요" /> : null}
      {wallets.map((w) => {
        const avg = w.balance ? (w.costBasis / toMajor(w.balance, w.currency)) : 0;
        return (
          <Card key={w.id}>
            <Row>
              <View>
                <Sub>{w.kind === 'cash' ? '💴 현금' : '🚇 교통카드'}</Sub>
                <Text style={[s.big, { fontSize: 30 }]}>{money(w.balance, w.currency)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Sub>취득 원가</Sub>
                <Text style={[s.body, s.num]}>{won(w.costBasis)}</Text>
                {avg ? <Sub>평균 1{w.currency} = {avg.toFixed(2)}원</Sub> : null}
              </View>
            </Row>
            {adjusting === w.id ? (
              <View style={{ marginTop: 12 }}>
                <Field label={`실제 잔액 (${w.currency})`} value={actual} onChangeText={setActual} keyboardType="decimal-pad" placeholder={String(toMajor(w.balance, w.currency))} autoFocus />
                <Sub>기록보다 적으면 차액을 ‘미분류 현금 지출’로 등록해요.</Sub>
                <Row style={{ gap: 8, marginTop: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button kind="secondary" title="취소" onPress={() => setAdjusting(null)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button title="맞추기" onPress={() => apply(w.id)} />
                  </View>
                </Row>
              </View>
            ) : (
              <View style={{ marginTop: 12 }}>
                <Button small kind="secondary" title="실제 잔액 맞추기" onPress={() => setAdjusting(w.id)} />
              </View>
            )}
          </Card>
        );
      })}
      <Card>
        <H>환전·충전 내역</H>
        <Sub>환전·현금 인출·교통카드 충전은 자산 이동이라 지출에 넣지 않아요. 쓸 때 지출로 잡혀요.</Sub>
        {moves.length === 0 ? <Empty text="내역이 없어요" /> : null}
        {moves.map((t) => (
          <ListItem key={t.transactionId} title={`${TYPE_LABEL[t.transactionType]} · ${t.merchantName}`} subtitle={dateLabel(t.transactionDate, l.trip.utcOffsetMinutes)} right={money(t.originalAmount, t.originalCurrency)} rightSub={won(t.estimatedBaseAmount)} />
        ))}
      </Card>
    </Screen>
  );
}
