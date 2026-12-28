/** S-04 거래 상세·편집 */
import { merchantLabel } from '@travel-one/core';
import React, { useEffect, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { DEFAULT_CATEGORIES, refundGuide } from '@travel-one/core';
import { useApp } from '../store';
import { METHOD_LABEL, SOURCE_ICON, SOURCE_LABEL, baseLabel, dateLabel, money, timeLabel, won } from '../format';
import { Button, Card, Chip, Field, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';
import { statusChips } from './TransactionsScreen';
import type { Nav, RootStack } from '../navigation';
import { isReceiptPhotoRef, receiptPhotoUri } from '../receiptPhoto';

function ReceiptPhotos({ refs }: { refs: string[] }) {
  const [uris, setUris] = useState<string[] | null>(null);
  const key = refs.join(',');
  useEffect(() => {
    let alive = true;
    Promise.all(refs.map(receiptPhotoUri)).then((u) => alive && setUris(u.filter((x): x is string => !!x)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!refs.length) return null;
  return (
    <Card>
      <H>영수증 사진</H>
      {uris?.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {uris.map((u) => (
            <Image key={u.slice(0, 80)} source={{ uri: u }} style={{ width: 120, height: 160, borderRadius: 8, backgroundColor: C.soft }} resizeMode="cover" testID="tx-receipt-photo" />
          ))}
        </View>
      ) : uris ? (
        <Sub>사진은 찍은 사람의 휴대폰에만 있어요.</Sub>
      ) : null}
    </Card>
  );
}

function KV({ k, v, edited }: { k: string; v: string; edited?: boolean }) {
  return (
    <Row style={{ paddingVertical: 6 }}>
      <Sub>{k}</Sub>
      <Text style={[s.body, { flexShrink: 1, textAlign: 'right' }]}>
        {edited ? '✎ ' : ''}
        {v}
      </Text>
    </Row>
  );
}

export function TxDetailScreen() {
  const { params } = useRoute<RouteProp<RootStack, 'TxDetail'>>();
  const nav = useNavigation<Nav>();
  const { ledger: l, version, refresh, showToast, connections } = useApp();
  const t = l.find(params.id);
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (t) {
      setMerchant(l.merchantOf(t));
      setAmount(String(t.override.baseAmount ?? ''));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t?.transactionId, editing]);

  if (!t) return <Screen><Sub>거래를 찾을 수 없어요</Sub></Screen>;
  const off = l.trip.utcOffsetMinutes;
  const base = l.trip.baseCurrency;
  const o = t.override;
  const related = l.list({ includeDeleted: true }).filter((x) => x.refundOf === t.transactionId);
  const dup = t.suspectedDuplicateOf ? l.find(t.suspectedDuplicateOf) : undefined;
  const guide = refundGuide(t, connections.catalog(), connections.list(), l.merchantOf(t));
  const canRefund = !t.refundOf && t.transactionType === 'purchase' && !['voided', 'refunded', 'excluded'].includes(t.paymentStatus);
  const signals = l.storedSignals().filter((g) => t.signalIds.includes(g.id));
  const parts = t.deletedAt ? [] : l.mergedParts(t.transactionId);
  const photoRefs = [...new Set([t.originalDataReference, ...signals.filter((g) => g.source === 'receipt').map((g) => g.rawRef)].filter(isReceiptPhotoRef))];

  const split = (signalId: string) => {
    const out = l.splitMerged(t.transactionId, signalId, { actorId: l.userId });
    refresh();
    showToast({ text: `따로 나눴어요: ${l.merchantOf(out)} ${money(out.originalAmount, out.originalCurrency)}` });
  };

  const save = () => {
    const n = amount.trim() === '' ? undefined : Number(amount.replace(/[^\d]/g, ''));
    l.edit(t.transactionId, { merchantName: merchant !== t.merchantName ? merchant : undefined, baseAmount: n });
    setEditing(false);
    showToast({ text: '수정했어요. 원본은 그대로 보관돼요' });
  };

  return (
    <Screen>
      <Card>
        <Row>
          <Text style={{ fontSize: 28 }}>{SOURCE_ICON[t.paymentSource]}</Text>
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={[s.body, { fontWeight: '700', fontSize: 18 }]}>{merchantLabel(l.merchantOf(t))}</Text>
            <Sub>
              {dateLabel(l.dateOf(t), off)} {timeLabel(l.dateOf(t), off)}
            </Sub>
          </View>
        </Row>
        <Text style={[s.big, { fontSize: 32, marginTop: 12 }]}>{money(t.originalAmount, t.originalCurrency)}</Text>
        <Sub>예산 반영 {baseLabel(l, t)}{l.isShared(t) ? ' (내 분담액)' : ''}</Sub>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
          {statusChips(l, t).map((c) => (
            <Chip key={c.label} label={c.label} tone={c.tone} />
          ))}
        </View>
        {t.reviewReason && t.paymentStatus === 'needs_review' ? <Sub style={{ marginTop: 8, color: (C.dark ? '#f3c260' : '#8a5a00') }}>확인 필요 사유: {t.reviewReason}</Sub> : null}
      </Card>

      {t.paymentStatus === 'needs_review' ? (
        <Card>
          <H>이 결제를 확인해 주세요</H>
          <View style={{ gap: 8 }}>
            <Button title="여행 지출에 포함" onPress={() => (l.confirm(t.transactionId), refresh())} />
            {dup ? <Button kind="secondary" title={`${l.merchantOf(dup)}와 같은 결제로 합치기`} onPress={() => (l.mergeManually(dup.transactionId, t.transactionId), nav.goBack())} /> : null}
            <Button kind="secondary" title="여행과 무관 · 제외" onPress={() => (l.exclude(t.transactionId), refresh())} />
          </View>
        </Card>
      ) : null}

      <ReceiptPhotos refs={photoRefs} />

      {parts.length ? (
        <Card>
          <H>하나로 합쳐진 결제</H>
          <Sub>다른 결제인데 같은 결제로 합쳐졌다면 따로 나누세요. 같은 금액의 결제가 하나 더 생겨요.</Sub>
          {parts.map((p) => (
            <Row key={p.signalId} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8, marginTop: 6 }}>
              <Text style={[s.body, { flex: 1 }]}>
                {SOURCE_ICON[p.source]} {p.mergedTransactionId ? `직접 합친 결제 (${SOURCE_LABEL[p.source]})` : SOURCE_LABEL[p.source]} · {timeLabel(p.receivedAt, off)}
              </Text>
              <Button small kind="secondary" title="따로 나누기" onPress={() => split(p.signalId)} testID={`split-${p.signalId}`} />
            </Row>
          ))}
        </Card>
      ) : null}

      <Card>
        <Row>
          <H>정보</H>
          {!editing && !t.deletedAt ? <Button small kind="ghost" title="편집" onPress={() => setEditing(true)} /> : null}
        </Row>
        {editing ? (
          <View>
            <Field label="가맹점 이름" value={merchant} onChangeText={setMerchant} />
            <Field label={`예산 반영 금액 (${base}, 비우면 자동 값)`} value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder={String(t.confirmedBaseAmount ?? t.estimatedBaseAmount)} />
            <Text style={s.label}>카테고리</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
              {DEFAULT_CATEGORIES.map((c) => (
                <Pressable key={c} onPress={() => l.edit(t.transactionId, { category: c })} style={[s.chip, { paddingVertical: 6, paddingHorizontal: 12, backgroundColor: l.categoryOf(t) === c ? C.btn : C.soft }]}>
                  <Text style={[s.chipText, l.categoryOf(t) === c && { color: C.onBtn }]}>{c}</Text>
                </Pressable>
              ))}
            </View>
            <Toggle label="공동 경비" hint="개인 예산에는 내 분담액만 들어가요" value={l.isShared(t)} onChange={(v) => l.edit(t.transactionId, { shared: v })} />
            <Toggle label="여행 예산에 포함" value={o.budgetInclusion ?? t.budgetInclusionFlag} onChange={(v) => l.edit(t.transactionId, { budgetInclusion: v })} />
            <Row style={{ gap: 8, marginTop: 8 }}>
              <View style={{ flex: 1 }}>
                <Button kind="secondary" title="취소" onPress={() => setEditing(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title="저장" onPress={save} testID="save-edit" />
              </View>
            </Row>
          </View>
        ) : (
          <View>
            <KV k="카테고리" v={l.categoryOf(t)} edited={o.category != null} />
            <KV k="결제 수단" v={`${METHOD_LABEL[t.paymentMethod]}${t.maskedCardIdentifier ? ` ****${t.maskedCardIdentifier}` : ''}`} />
            <KV k="위치" v={t.merchantLocation ?? '-'} />
            <KV k="인식 신뢰도" v={`${Math.round(t.detectionConfidence * 100)}%`} />
            {o.baseAmount != null ? <KV k="예산 반영 금액" v={won(o.baseAmount)} edited /> : null}
            {o.merchantName ? <KV k="원래 가맹점 이름" v={t.merchantName} /> : null}
          </View>
        )}
      </Card>

      {t.originalCurrency !== base ? (
        <Card>
          <H>환율·수수료</H>
          <KV k="적용 환율" v={`1 ${t.originalCurrency} = ${t.exchangeRate.toFixed(2)} ${base}`} />
          <KV k="예상 금액 (승인 시)" v={won(t.estimatedBaseAmount)} />
          <KV k="확정 청구 금액" v={t.confirmedBaseAmount == null ? '아직 확정 전' : won(t.confirmedBaseAmount)} />
          <KV k="해외 결제 수수료" v={won(t.transactionFee)} />
          {t.fxDifference ? <KV k="환율 차이" v={won(t.fxDifference)} /> : null}
        </Card>
      ) : null}

      <Card>
        <H>연결된 신호</H>
        {signals.map((g) => (
          <KV key={g.id} k={`${SOURCE_ICON[g.source]} ${SOURCE_LABEL[g.source]}`} v={g.rawRef ? '원문 기기에 보관' : '원문 없음'} />
        ))}
        {t.lineItems?.length ? <Sub>영수증 품목: {t.lineItems.join(', ')}</Sub> : null}
        {t.linkedBookingId ? <KV k="연결 예약" v={t.linkedBookingId} /> : null}
        {t.linkedItineraryId ? <KV k="연결 일정" v={l.itinerary.find((i) => i.id === t.linkedItineraryId)?.title ?? t.linkedItineraryId} /> : null}
        {related.map((r) => (
          <KV key={r.transactionId} k="환불" v={`${money(r.originalAmount, r.originalCurrency)} (${won(r.estimatedBaseAmount)})`} />
        ))}
      </Card>

      {canRefund ? (
        <Card testID="refund-guide">
          <H>환불</H>
          <Sub>환불은 {guide.serviceName}에서 직접 신청해요. 앱은 해당 페이지로 안내만 해요.</Sub>
          {guide.steps.map((x) => (
            <Text key={x} style={[s.body, { marginTop: 6 }]}>
              • {x}
            </Text>
          ))}
          {guide.url ? (
            <View style={{ marginTop: 10 }}>
              <Button kind="secondary" title={`${guide.serviceName} 열기${guide.connected ? ' (연결된 계정)' : ''}`} onPress={() => Linking.openURL(guide.url!)} />
            </View>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <H>수정 이력</H>
        {[...t.revisions].reverse().slice(0, 8).map((r) => (
          <KV key={r.version} k={`v${r.version} · ${r.actor === 'user' ? '사용자' : '자동'}`} v={r.message} />
        ))}
      </Card>

      <View style={{ gap: 8 }}>
        {t.userModifiedFlag ? <Button kind="secondary" title="원본으로 되돌리기" onPress={() => (l.revert(t.transactionId), showToast({ text: '원본 값으로 되돌렸어요' }))} /> : null}
        {t.deletedAt ? (
          <Button title="복원" onPress={() => (l.restore(t.transactionId), refresh())} />
        ) : (
          <Button
            kind="danger"
            title="삭제"
            onPress={() => {
              l.delete(t.transactionId);
              showToast({ text: `${l.merchantOf(t)} 삭제됨`, action: { label: '되돌리기', run: () => l.restore(t.transactionId) } });
              nav.goBack();
            }}
          />
        )}
      </View>
    </Screen>
  );
}
