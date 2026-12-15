/** S-05 수동 지출 추가 (3탭 이내 저장 목표: 금액 → 이름 → 저장). 영수증 사진을 붙이면 영수증 결제로 넣는다. */
import React, { useMemo, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { DEFAULT_CATEGORIES, classifyCategory, fxRateInfo, parseReceiptText, toMinor, type CurrencyCode, type PaymentSignal } from '@travel-one/core';
import { useApp } from '../store';
import { money, won } from '../format';
import { Button, Card, Field, Screen, Segmented, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';
import { pickReceiptPhoto, saveReceiptPhoto } from '../receiptPhoto';
import { isSupported as ocrSupported, recognizeReceipt } from '../../modules/receipt-ocr';

type Method = 'cash' | 'card' | 'transit_card';

function fxNote(c: CurrencyCode): string {
  const i = fxRateInfo(c);
  return i.source === 'live' && i.asOf ? `${i.asOf.slice(5).replace('-', '/')} 실시간 환율` : '예시 환율';
}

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
  const [photo, setPhoto] = useState<string | null>(null);
  const [items, setItems] = useState('');
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ocrNote, setOcrNote] = useState<string | null>(null);

  /** 사진 속 글자를 읽어 비어 있는 칸만 채운다 (이미 적은 값은 그대로). */
  const readPhoto = async (uri: string) => {
    if (!ocrSupported) return;
    setOcrNote('영수증 글자를 읽는 중…');
    try {
      const script = local === 'JPY' ? 'ja' : local === 'CNY' || local === 'TWD' || local === 'HKD' ? 'zh' : 'ko';
      const g = parseReceiptText(await recognizeReceipt(uri, script), local);
      const opts = [local, l.trip.baseCurrency];
      if (g.currency && opts.includes(g.currency)) setCurrency(g.currency);
      if (g.total != null) setAmountText((t) => t || String(g.total));
      if (g.merchant) setName((n) => n || g.merchant!);
      setOcrNote(g.total == null ? '금액을 찾지 못했어요. 사진을 보며 적어 주세요' : g.confidence >= 0.7 ? '영수증에서 읽은 값을 넣었어요. 맞는지 확인해 주세요' : '금액을 추측해서 넣었어요. 꼭 확인해 주세요');
    } catch {
      setOcrNote('글자를 읽지 못했어요. 사진을 보며 적어 주세요');
    }
  };

  const pick = async (from: 'camera' | 'library') => {
    setPhotoErr(null);
    try {
      const uri = await pickReceiptPhoto(from);
      if (uri) {
        setPhoto(uri);
        readPhoto(uri);
      }
    } catch (e) {
      setPhotoErr(e instanceof Error ? e.message : '사진을 가져오지 못했어요');
    }
  };

  const amount = toMinor(Number(amountText.replace(/[^\d.]/g, '')) || 0, currency);
  const suggested = name ? classifyCategory(name, l.categoryRules) : '기타';
  const category = cat ?? suggested;
  const wallet = useMemo(() => l.wallets.list().find((w) => w.kind === (method === 'cash' ? 'cash' : 'transit_card') && w.currency === currency), [l, method, currency, amount]);
  const walletShort = method !== 'card' && (!wallet || wallet.balance < amount);
  const rate = currency === l.trip.baseCurrency ? 1 : l.fx.rate(currency, l.trip.baseCurrency);

  const save = async () => {
    setBusy(true);
    let rawRef: string | undefined;
    try {
      if (photo) rawRef = await saveReceiptPhoto(photo);
    } catch {
      setPhotoErr('사진을 저장하지 못했어요. 사진 없이 저장하려면 사진을 빼 주세요');
      setBusy(false);
      return;
    }
    setBusy(false);
    const lineItems = items.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 50);
    const base: Omit<PaymentSignal, 'kind'> = {
      source: photo ? 'receipt' : 'manual',
      ...(rawRef ? { rawRef } : {}),
      ...(lineItems.length ? { lineItems } : {}),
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
    setPhoto(null);
    setItems('');
    if (r.transaction) nav.navigate('TxDetail', { id: r.transaction.transactionId });
  };

  return (
    <Screen>
      <Card>
        <Text style={s.label}>영수증 사진 (선택)</Text>
        {photo ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Image source={{ uri: photo }} style={{ width: 72, height: 96, borderRadius: 8, backgroundColor: C.soft }} resizeMode="cover" testID="receipt-thumb" />
            <View style={{ flex: 1, gap: 6 }}>
              <Sub>{ocrNote ?? '사진은 이 휴대폰에만 저장돼요. 사진을 보며 금액과 가게 이름을 적어 주세요.'} 카드 결제 알림과 같은 결제면 하나로 합쳐요.</Sub>
              <Button small kind="ghost" title="사진 빼기" onPress={() => {
                setPhoto(null);
                setOcrNote(null);
              }} />
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button small kind="secondary" title="📷 찍기" onPress={() => pick('camera')} testID="receipt-camera" />
            </View>
            <View style={{ flex: 1 }}>
              <Button small kind="secondary" title="🖼 사진에서 고르기" onPress={() => pick('library')} testID="receipt-library" />
            </View>
          </View>
        )}
        {photoErr ? <Sub style={{ color: C.spent, marginTop: 4 }}>{photoErr}</Sub> : null}
      </Card>
      <Card>
        <Segmented
          value={currency}
          onChange={setCurrency}
          options={[...new Set([local, l.trip.baseCurrency])].map((c) => ({ value: c, label: c === 'KRW' ? '원 (KRW)' : c === 'JPY' ? '엔 (JPY)' : c }))}
        />
        <Field label="금액" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0" autoFocus testID="amount" style={[s.input, { fontSize: 32, fontWeight: '800', minHeight: 64 }]} />
        {amount > 0 && currency !== l.trip.baseCurrency ? <Sub>약 {won(amount * rate)} ({fxNote(currency)})</Sub> : null}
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
            <Pressable key={c} onPress={() => setCat(c)} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: category === c ? C.btn : C.soft }]} accessibilityRole="button">
              <Text style={[s.chipText, category === c && { color: C.onBtn }]}>{c}</Text>
            </Pressable>
          ))}
        </View>
        {photo ? <Field label="품목 (쉼표로 나눠서, 선택)" value={items} onChangeText={setItems} placeholder="예: 오니기리, 녹차" testID="receipt-items" /> : null}
        <Toggle label="공동 경비" hint="동행자와 나눠 낼 지출" value={shared} onChange={setShared} />
      </Card>
      <Button title={photo ? '영수증으로 저장' : '저장'} onPress={save} disabled={amount <= 0 || walletShort || busy} testID="save-expense" />
      <Sub>사진 속 글자 자동 읽기는 출시 전에 붙여요. 지금은 사진과 함께 직접 적어 저장해요.</Sub>
    </Screen>
  );
}
