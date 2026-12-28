/** S-03 거래 목록 */
import { merchantLabel } from '@travel-one/core';
import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ASSET_MOVEMENT_TYPES, HOLD_TYPES, type Transaction, type TripLedger } from '@travel-one/core';
import { useApp } from '../store';
import { useStyle } from '../style/StyleProvider';
import { SOURCE_ICON, STATUS_LABEL, TYPE_LABEL, baseLabel, dateLabel, money, timeLabel } from '../format';
import { Card, Chip, Empty, Screen, Segmented, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';

type Filter = 'all' | 'review' | 'asset' | 'deleted';
/** 내역 한 줄 높이 (모든 칸을 같은 크기로, 마지막 '+ 추가하기' 칸도 같은 높이). */
export const ROW_H = 84;

/** 영수증 올리기 칸: 비어 있으면 크게, 내역이 있으면 마지막 줄에 같은 크기로 (Son 2026-12-17). */
function AddReceipt({ big, onPress }: { big?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="영수증 추가하기"
      testID={big ? 'tx-add-receipt-big' : 'tx-add-receipt'}
      style={({ pressed }) => ({
        height: big ? 180 : ROW_H,
        marginTop: big ? 24 : 6,
        marginBottom: big ? 0 : 8,
        borderRadius: Math.max(12, C.radius),
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: C.accent,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: big ? 'column' : 'row',
        gap: big ? 6 : 8,
        backgroundColor: pressed ? C.soft2 : 'transparent',
      })}
    >
      <Text style={{ color: C.accent, fontSize: big ? 44 : 22, fontWeight: '900', lineHeight: big ? 50 : 26 }}>＋</Text>
      <Text style={{ color: C.accent, fontWeight: '800', fontSize: big ? 18 : 15 }}>{big ? '영수증' : '추가하기'}</Text>
      {big ? <Sub>찍거나 고르면 상호·메뉴·금액을 읽어 기록해요</Sub> : null}
    </Pressable>
  );
}

export function statusChips(l: TripLedger, t: Transaction) {
  const chips: Array<{ label: string; tone: 'default' | 'ok' | 'warn' | 'review' | 'muted' | 'asset' }> = [];
  if (t.deletedAt) chips.push({ label: '삭제됨', tone: 'muted' });
  if (ASSET_MOVEMENT_TYPES.includes(t.transactionType)) chips.push({ label: `자산 이동 · ${TYPE_LABEL[t.transactionType]}`, tone: 'asset' });
  else if (HOLD_TYPES.includes(t.transactionType)) chips.push({ label: `${TYPE_LABEL[t.transactionType]} · 보류`, tone: 'review' });
  else if (t.refundOf) chips.push({ label: TYPE_LABEL[t.transactionType] ?? '환불', tone: 'ok' });
  const st = t.paymentStatus;
  if (!ASSET_MOVEMENT_TYPES.includes(t.transactionType) && !t.refundOf)
    chips.push({ label: STATUS_LABEL[st], tone: st === 'needs_review' ? 'review' : st === 'captured' ? 'ok' : ['voided', 'excluded', 'refunded', 'released'].includes(st) ? 'muted' : 'default' });
  if (l.isShared(t)) chips.push({ label: '공동', tone: 'default' });
  if (t.userModifiedFlag) chips.push({ label: '✎ 수정됨', tone: 'default' });
  if (t.paymentSources.length > 1) chips.push({ label: `출처 ${t.paymentSources.length}개 통합`, tone: 'default' });
  return chips;
}

export function TxRow({ t, onPress, onLongPress }: { t: Transaction; onPress: () => void; onLongPress?: () => void }) {
  const { ledger: l } = useApp();
  const counted = l.personalAmount(t);
  const asset = ASSET_MOVEMENT_TYPES.includes(t.transactionType);
  const { preset } = useStyle();
  const local = money(t.originalAmount, t.originalCurrency);
  const base = asset ? '지출 아님' : counted ? baseLabel(l, t, counted) : '반영 안 함';
  // 원화 먼저: 원화(반영 금액)를 크게, 현지 통화는 아래 (원화 결제거나 반영 안 한 결제는 현지 금액 그대로)
  const krwFirst = preset.currencyFirst === 'krw' && !asset && counted !== 0 && t.originalCurrency !== l.trip.baseCurrency;
  return (
    <Pressable
      testID={`tx-${t.transactionId}`}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [s.item, { height: ROW_H, overflow: 'hidden' }, pressed && { backgroundColor: C.soft2 }]}
      accessibilityRole="button"
      accessibilityHint="길게 누르면 삭제"
    >
      <Text style={s.icon}>{SOURCE_ICON[t.paymentSource]}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.body} numberOfLines={1}>
          {merchantLabel(l.merchantOf(t))}
        </Text>
        <Sub>
          {timeLabel(l.dateOf(t), l.trip.utcOffsetMinutes)} · {l.categoryOf(t)}
        </Sub>
        <View style={{ flexDirection: 'row', flexWrap: 'nowrap', overflow: 'hidden' }}>
          {statusChips(l, t).slice(0, 3).map((c) => (
            <Chip key={c.label} label={c.label} tone={c.tone} />
          ))}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
        <Text style={[s.body, s.num, { fontSize: 16 }]}>{krwFirst ? base : local}</Text>
        <Sub>{krwFirst ? local : base}</Sub>
      </View>
    </Pressable>
  );
}

export function TransactionsScreen() {
  const { ledger: l, version, showToast } = useApp();
  const nav = useNavigation<Nav>();
  const [filter, setFilter] = useState<Filter>('all');

  const groups = useMemo(() => {
    const items = l
      .list({ includeDeleted: filter === 'deleted' })
      .filter((t) =>
        filter === 'review' ? t.paymentStatus === 'needs_review' : filter === 'asset' ? ASSET_MOVEMENT_TYPES.includes(t.transactionType) : filter === 'deleted' ? !!t.deletedAt : true,
      )
      .sort((a, b) => Date.parse(l.dateOf(b)) - Date.parse(l.dateOf(a)));
    const m = new Map<string, Transaction[]>();
    for (const t of items) {
      const k = l.localDateOf(t);
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return [...m.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l, version, filter]);

  const remove = (t: Transaction) => {
    l.delete(t.transactionId);
    showToast({ text: `${l.merchantOf(t)} 삭제됨`, action: { label: '되돌리기', run: () => l.restore(t.transactionId) } });
  };

  return (
    <Screen>
      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: '전체' },
          { value: 'review', label: '확인 필요' },
          { value: 'asset', label: '자산 이동' },
          { value: 'deleted', label: '삭제됨' },
        ]}
      />
      <Sub>확정 전 금액은 ‘약’으로 표시돼요. 길게 누르면 삭제할 수 있어요.</Sub>
      {groups.length === 0 ? (filter === 'all' ? <AddReceipt big onPress={() => nav.navigate('Add', { receipt: true })} /> : <Empty text="거래가 없어요" />) : null}
      {groups.map(([date, txs]) => (
        <Card key={date} style={{ paddingVertical: 4 }}>
          <Text style={[s.sub, { fontWeight: '700', color: C.ink, paddingTop: 10 }]}>{dateLabel(`${date}T12:00:00Z`, 0)}</Text>
          {txs.map((t) => (
            <TxRow key={t.transactionId} t={t} onPress={() => nav.navigate('TxDetail', { id: t.transactionId })} onLongPress={t.deletedAt ? undefined : () => remove(t)} />
          ))}
        </Card>
      ))}
      {groups.length && filter === 'all' ? <AddReceipt onPress={() => nav.navigate('Add', { receipt: true })} /> : null}
    </Screen>
  );
}
