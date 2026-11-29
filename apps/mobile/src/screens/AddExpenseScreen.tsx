/** S-05 수동 지출 추가 (3탭 이내 저장 목표: 금액 → 이름 → 저장) */
import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { DEFAULT_CATEGORIES, classifyCategory, toMinor, type PaymentSignal } from '@travel-one/core';
import { useApp } from '../store';
import { money, won } from '../format';
import { Button, Card, Field, Screen, Segmented, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';

type Method = 'cash' | 'card' | 'transit_card';

export function AddExpenseScreen() {
  const { ledger: l, ingest } = useApp();
  const nav = useNavigation<Nav>();
  const local = l.trip.localCurrencies[0] ?? l.trip.baseCurrency;
  const [currency, setCurrency] = useState(local);
  const [amountText, setAmountText] = useState('');
  const [name, setName] = useState('');
  const [method, setMethod] = useState<Method>('cash');
  const [cat, setCat] = useState<string | null>(null);
  const [shared, setShared] = useState(false);

  const amount = toMinor(Number(amountText.replace(/[^\d.]/g, '')) || 0, currency);
  const suggested = name ? classifyCategory(name, l.categoryRules) : '기타';
  const category = cat ?? suggested;
  const wallet = useMemo(() => l.wallets.list().find((w) => w.kind === (method === 'cash' ? 'cash' : 'transit_card') && w.currency === currency), [l, method, currency, amount]);
  const walletShort = method !== 'card' && (!wallet || wallet.balance < amount);
  const rate = currency === l.trip.baseCurrency ? 1 : l.fx.rate(currency, l.trip.baseCurrency);

  const save = () => {
    const base: Omit<PaymentSignal, 'kind'> = {
      source: 'manual',
      merchantName: name.trim() || category,
      amount,
      currency,
      category,
      shared,
      paymentMethod: method,
      occurredAt: l.now(),
    };
    const kind = method === 'cash' ? 'cash_spend' : method === 'transit_card' ? 'transit_spend' : 'purchase';
    const [r] = ingest({ ...base, kind } as PaymentSignal);
    if (r.action === 'insufficient_balance') return;
    setAmountText('');
    setName('');
    setCat(null);
    setShared(false);
    if (r.transaction) nav.navigate('TxDetail', { id: r.transaction.transactionId });
  };

  return (
    <Screen>
      <Card>
        <Segmented
          value={currency}
          onChange={setCurrency}
          options={[...new Set([local, l.trip.baseCurrency])].map((c) => ({ value: c, label: c === 'KRW' ? '원 (KRW)' : c === 'JPY' ? '엔 (JPY)' : c }))}
        />
        <Field label="금액" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0" autoFocus testID="amount" style={[s.input, { fontSize: 32, fontWeight: '800', minHeight: 64 }]} />
        {amount > 0 && currency !== l.trip.baseCurrency ? <Sub>약 {won(amount * rate)} (현재 환율 기준)</Sub> : null}
        <View style={{ height: 8 }} />
        <Field label="어디서 썼나요" value={name} onChangeText={setName} placeholder="예: 라멘집" testID="merchant" />
        <Text style={s.label}>결제 수단</Text>
        <Segmented<Method>
          value={method}
          onChange={setMethod}
          options={[
            { value: 'cash', label: '현금' },
            { value: 'card', label: '카드' },
            { value: 'transit_card', label: '교통카드' },
          ]}
        />
        {method !== 'card' ? (
          <Sub style={{ marginTop: 6, color: walletShort ? C.spent : C.mute }}>
            {wallet
              ? `${wallet.name} 잔액 ${money(wallet.balance, wallet.currency)}${amount ? ` → ${money(wallet.balance - amount, wallet.currency)}` : ''}`
              : `${method === 'cash' ? '현금' : '교통카드'} 지갑이 없어요. 먼저 환전·충전을 기록해 주세요`}
            {walletShort && wallet ? ' · 잔액 부족' : ''}
          </Sub>
        ) : null}
        <Text style={[s.label, { marginTop: 14 }]}>카테고리 {cat ? '' : `(추천: ${suggested})`}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {DEFAULT_CATEGORIES.map((c) => (
            <Pressable key={c} onPress={() => setCat(c)} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: category === c ? C.ink : '#eef1f5' }]} accessibilityRole="button">
              <Text style={[s.chipText, category === c && { color: '#fff' }]}>{c}</Text>
            </Pressable>
          ))}
        </View>
        <Toggle label="공동 경비" hint="동행자와 나눠 낼 지출" value={shared} onChange={setShared} />
      </Card>
      <Button title="저장" onPress={save} disabled={amount <= 0 || walletShort} testID="save-expense" />
      <Sub>영수증 촬영(OCR)은 1단계에서 카메라와 함께 붙여요.</Sub>
    </Screen>
  );
}
