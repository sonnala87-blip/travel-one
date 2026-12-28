/**
 * S-05 지출 추가 (3탭 이내 저장 목표: 금액 → 이름 → 저장).
 * 영수증: 찍거나 고르면 상호·메뉴·메뉴별 금액·총금액을 읽어 채우고, 총금액이 지출 금액이 된다 (Son 2026-12-17).
 * 글자 읽기는 안드로이드 ML Kit(기기 안). 웹 테스트판에서는 '예시 영수증'으로 흐름만 볼 수 있다.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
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
  const [items, setItems] = useState<Array<{ name: string; price: string }>>([]);
  const [readFrom, setReadFrom] = useState<string | null>(null);
  const route = useRoute();
  const askFirst = !!(route.params as { receipt?: boolean } | undefined)?.receipt;
  const [chooser, setChooser] = useState(askFirst);
  useEffect(() => {
    if (askFirst) setChooser(true);
  }, [askFirst]);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ocrNote, setOcrNote] = useState<string | null>(null);

  /** 사진 속 글자를 읽어 비어 있는 칸만 채운다 (이미 적은 값은 그대로). */
  const applyLines = (lines: string[]) => {
    const g = parseReceiptText(lines, local);
    const opts = [local, l.trip.baseCurrency];
    if (g.currency && opts.includes(g.currency)) setCurrency(g.currency);
    // 총금액이 지출 금액. 합계 줄을 못 찾으면 메뉴 금액을 더한다
    const sum = g.items.reduce((a, x) => a + x.price, 0);
    const total = g.total ?? (sum > 0 ? sum : null);
    if (total != null) setAmountText(String(total));
    if (g.merchant) setName(g.merchant);
    if (g.items.length) setItems(g.items.map((x) => ({ name: x.name, price: String(x.price) })));
    setReadFrom(g.merchant ?? '영수증');
    return { ...g, total };
  };
  const readPhoto = async (uri: string) => {
    if (!ocrSupported) {
      setOcrNote(Platform.OS === 'web' ? '테스트판(웹)에서는 글자 읽기가 안 돼요. 앱(안드로이드)에서는 자동으로 읽어요. 아래 칸을 직접 적거나 예시 영수증으로 해 보세요.' : '이 기기에서는 글자 읽기가 안 돼요. 사진을 보며 적어 주세요.');
      return;
    }
    setOcrNote('영수증 글자를 읽는 중…');
    try {
      const script = local === 'JPY' ? 'ja' : local === 'CNY' || local === 'TWD' || local === 'HKD' ? 'zh' : 'ko';
      const g = applyLines(await recognizeReceipt(uri, script));
      setOcrNote(g.total == null ? '금액을 찾지 못했어요. 사진을 보며 적어 주세요' : g.confidence >= 0.7 ? '영수증에서 읽은 값을 넣었어요. 맞는지 확인해 주세요' : '금액을 추측해서 넣었어요. 꼭 확인해 주세요');
    } catch {
      setOcrNote('글자를 읽지 못했어요. 사진을 보며 적어 주세요');
    }
  };

  /** 웹 테스트판용: 예시 영수증 글자로 같은 흐름을 보여 준다. */
  const trySample = () => {
    setChooser(false);
    const lines =
      local === 'JPY'
        ? ['ラーメン 一蘭 札幌店', '2026-12-17 12:40', 'ラーメン 2 1,960', '替玉 210', '半熟塩ゆで玉子 140', '小計 2,310', '合計 ¥2,310']
        : ['카페 모래알', '사업자번호 123-45-67890', '2026-12-17 14:02', '아메리카노 2 9,000', '카페라떼 1 5,000', '치즈케이크 6,500', '합계 20,500원'];
    applyLines(lines);
    setOcrNote('예시 영수증을 읽은 결과예요. 실제 앱에서는 찍은 사진을 이렇게 읽어요.');
  };

  const pick = async (from: 'camera' | 'library') => {
    setChooser(false);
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
    const lineItems = items
      .filter((x) => x.name.trim())
      .map((x) => (Number(x.price.replace(/[^\d.]/g, '')) > 0 ? `${x.name.trim()} ${Number(x.price.replace(/[^\d.]/g, '')).toLocaleString('ko-KR')}` : x.name.trim()))
      .slice(0, 50);
    const base: Omit<PaymentSignal, 'kind'> = {
      source: photo || readFrom ? 'receipt' : 'manual',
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
    setItems([]);
    setReadFrom(null);
    setOcrNote(null);
    if (r.transaction) nav.navigate('TxDetail', { id: r.transaction.transactionId });
  };

  return (
    <Screen>
      <Modal visible={chooser} transparent animationType="fade" onRequestClose={() => setChooser(false)}>
        <Pressable onPress={() => setChooser(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: C.card, padding: 20, gap: 10, borderTopLeftRadius: 20, borderTopRightRadius: 20 }} testID="receipt-chooser">
            <Text style={[s.body, { fontWeight: '800', fontSize: 18 }]}>🧾 영수증 올리기</Text>
            <Sub>상호·메뉴·메뉴별 금액·총금액을 읽어서 적어 두고, 총금액을 지출로 넣어요.</Sub>
            <Button title="📷 카메라로 찍기" onPress={() => pick('camera')} testID="receipt-choose-camera" />
            <Button kind="secondary" title="🖼 사진에서 고르기" onPress={() => pick('library')} testID="receipt-choose-library" />
            {!ocrSupported ? <Button kind="secondary" title="🧪 예시 영수증으로 해 보기" onPress={trySample} testID="receipt-choose-sample" /> : null}
            <Button kind="ghost" title="취소" onPress={() => setChooser(false)} />
          </Pressable>
        </Pressable>
      </Modal>
      <Card>
        <Text style={s.label}>영수증</Text>
        {photo ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Image source={{ uri: photo }} style={{ width: 72, height: 96, borderRadius: 8, backgroundColor: C.soft }} resizeMode="cover" testID="receipt-thumb" />
            <View style={{ flex: 1, gap: 6 }}>
              <Sub>{ocrNote ?? '사진은 이 휴대폰에만 저장돼요.'}</Sub>
              <Button small kind="ghost" title="사진 빼기" onPress={() => {
                setPhoto(null);
                setOcrNote(null);
              }} />
            </View>
          </View>
        ) : (
          <>
            {ocrNote ? <Sub style={{ marginBottom: 6 }}>{ocrNote}</Sub> : null}
            <Button small kind="secondary" title="🧾 영수증 찍기·고르기" onPress={() => setChooser(true)} testID="receipt-open" />
          </>
        )}
        {photoErr ? <Sub style={{ color: C.spent, marginTop: 4 }}>{photoErr}</Sub> : null}
        {photo || readFrom || items.length ? (
          <View style={{ marginTop: 12 }} testID="receipt-items">
            <Text style={s.label}>메뉴 · 금액</Text>
            {items.map((x, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                <TextInput value={x.name} onChangeText={(v) => setItems((a) => a.map((y, j) => (j === i ? { ...y, name: v } : y)))} placeholder="메뉴" placeholderTextColor={C.mute} style={[s.input, { flex: 2, minWidth: 0, width: 'auto', marginTop: 0 }]} testID={`receipt-item-name-${i}`} />
                <TextInput value={x.price} onChangeText={(v) => setItems((a) => a.map((y, j) => (j === i ? { ...y, price: v } : y)))} placeholder="금액" placeholderTextColor={C.mute} keyboardType="decimal-pad" style={[s.input, { flex: 1, minWidth: 0, width: 'auto', marginTop: 0, textAlign: 'right' }]} testID={`receipt-item-price-${i}`} />
                <Pressable onPress={() => setItems((a) => a.filter((_, j) => j !== i))} hitSlop={6} accessibilityRole="button" accessibilityLabel="메뉴 지우기" style={{ padding: 6 }}>
                  <Text style={{ fontSize: 16 }}>🗑️</Text>
                </Pressable>
              </View>
            ))}
            <Pressable onPress={() => setItems((a) => [...a, { name: '', price: '' }])} accessibilityRole="button" style={{ paddingVertical: 6 }} testID="receipt-item-add">
              <Text style={{ color: C.accent, fontWeight: '700' }}>+ 메뉴 추가</Text>
            </Pressable>
            {items.length ? (
              <Sub>
                메뉴 합 {items.reduce((a, x) => a + (Number(x.price.replace(/[^\d.]/g, '')) || 0), 0).toLocaleString('ko-KR')} · 총금액은 아래 '금액' 칸에 들어가요
              </Sub>
            ) : null}
          </View>
        ) : null}
      </Card>
      <Card>
        <Segmented
          value={currency}
          onChange={setCurrency}
          options={[...new Set([local, l.trip.baseCurrency])].map((c) => ({ value: c, label: c === 'KRW' ? '원 (KRW)' : c === 'JPY' ? '엔 (JPY)' : c }))}
        />
        <Field label="금액" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0" autoFocus={!askFirst} testID="amount" style={[s.input, { fontSize: 32, fontWeight: '800', minHeight: 64 }]} />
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
        <Toggle label="공동 경비" hint="동행자와 나눠 낼 지출" value={shared} onChange={setShared} />
      </Card>
      <Button title={photo || readFrom ? '영수증으로 저장' : '저장'} onPress={save} disabled={amount <= 0 || walletShort || busy} testID="save-expense" />
      <Sub>영수증 글자는 이 휴대폰 안에서만 읽고, 사진은 서버로 보내지 않아요. 읽은 값이 틀리면 고쳐서 저장해 주세요.</Sub>
    </Screen>
  );
}
