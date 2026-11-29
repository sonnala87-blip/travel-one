/**
 * 예약 메일 전달: 내 전용 주소로 예약 확인 메일을 전달하면 예약 정보만 읽어 여기에 모은다.
 * 받은 예약은 사용자가 보고 '추가'해야 원장에 들어간다. 메일 붙여넣기는 로그인 없이도 된다 (휴대폰 안에서만 읽음).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';
import { parseBookingEmail, type ParsedBookingEmail } from '@travel-one/core';
import { ApiError, inboxApi, type Inbox, type InboxItem } from '../api';
import { useApp } from '../store';
import { money } from '../format';
import { Banner, Button, Card, Chip, Empty, Field, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';

const KIND: Record<ParsedBookingEmail['kind'], string> = { flight: '항공권', hotel: '숙소', activity: '투어·입장권', transport: '교통', rental: '렌터카', package: '여행 상품', other: '예약' };
const STATUS: Record<ParsedBookingEmail['status'], { label: string; tone: 'ok' | 'review' | 'warn' }> = {
  confirmed: { label: '결제 완료', tone: 'ok' },
  pay_later: { label: '현장 결제', tone: 'review' },
  cancelled: { label: '취소됨', tone: 'warn' },
};
const MISSING: Record<string, string> = { provider: '사이트', bookingRef: '예약 번호', amount: '금액', date: '날짜' };

function BookingSummary({ b }: { b: ParsedBookingEmail }) {
  const dates = [b.startDate, b.endDate].filter(Boolean).map((d) => d!.slice(5).replace('-', '/')).join(' ~ ');
  return (
    <View style={{ gap: 4 }}>
      <Row>
        <Text style={[s.body, { fontWeight: '700', flex: 1 }]} numberOfLines={2}>
          {b.title || KIND[b.kind]}
        </Text>
        {b.amount != null && b.currency ? <Text style={[s.body, s.num]}>{money(b.amount, b.currency)}</Text> : null}
      </Row>
      <Row style={{ justifyContent: 'flex-start', gap: 6 }}>
        <Chip label={STATUS[b.status].label} tone={STATUS[b.status].tone} />
        <Chip label={KIND[b.kind]} />
      </Row>
      <Sub>{[b.providerName, b.bookingRef ? `예약 번호 ${b.bookingRef}` : null, dates].filter(Boolean).join(' · ')}</Sub>
      {b.missing.length ? <Sub style={{ color: C.scheduled }}>못 찾은 정보: {b.missing.map((m) => MISSING[m] ?? m).join(', ')}</Sub> : null}
      {b.status === 'pay_later' ? <Sub>추가하면 체크인 날 낼 ‘결제 예정 금액’으로 예산에 잡혀요.</Sub> : null}
      {b.status === 'cancelled' ? <Sub>추가하면 같은 예약의 결제가 취소로 바뀌어요. 환불은 앱이 하지 않아요. {b.providerName ?? '예약한 사이트'}에서 직접 신청해 주세요.</Sub> : null}
    </View>
  );
}

export function BookingInboxScreen() {
  const { auth, user, applyBooking, ledger: l } = useApp();
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const consentOn = l.privacy.consents.email;

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      setInbox(await inboxApi.get(auth));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '받은 예약을 불러오지 못했어요');
    } finally {
      setLoading(false);
    }
  }, [auth, user]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => setCopied(false), [inbox?.address]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '요청을 처리하지 못했어요');
    }
  };

  const add = (it: InboxItem) =>
    act(async () => {
      if (it.booking) applyBooking(it.booking);
      await inboxApi.remove(auth, it.id);
    });

  const pasted = body.trim() ? parseBookingEmail({ subject, text: body, receivedAt: new Date().toISOString() }) : null;

  return (
    <Screen>
      <Card>
        <H>예약 메일 전달 주소</H>
        <Sub>항공권·숙소·투어 예약 확인 메일을 이 주소로 전달하면 사이트, 예약 번호, 날짜, 금액만 읽어 아래에 모아요. 메일 본문은 저장하지 않고, 추가할지는 직접 골라요.</Sub>
        {!consentOn ? <Banner text="데이터·권한에서 ‘예약 메일’ 수집이 꺼져 있어 메일을 읽지 않아요" /> : null}
        {!user ? (
          <Sub style={{ marginTop: 10 }}>로그인하면 내 전용 주소를 받을 수 있어요. 로그인 없이도 아래에 메일을 붙여넣어 쓸 수 있어요.</Sub>
        ) : loading && !inbox ? (
          <ActivityIndicator style={{ marginTop: 12 }} />
        ) : inbox && !inbox.enabled ? (
          <Sub style={{ marginTop: 10 }}>서버에 메일 받기가 아직 설정되지 않았어요. 지금은 아래에 메일을 붙여넣어 주세요.</Sub>
        ) : inbox?.address ? (
          <View style={{ marginTop: 12, gap: 8 }}>
            <Text selectable style={[s.body, { fontWeight: '700', fontFamily: 'monospace' }]} testID="inbox-address">
              {inbox.address}
            </Text>
            <Row style={{ gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  title={copied ? '복사했어요' : '주소 복사'}
                  testID="inbox-copy"
                  onPress={() => {
                    Clipboard.setStringAsync(inbox.address!).then(() => setCopied(true));
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button kind="secondary" title="새 주소로 바꾸기" onPress={() => act(() => inboxApi.createAddress(auth))} />
              </View>
            </Row>
            <Sub>주소가 다른 사람에게 알려졌으면 새 주소로 바꾸세요. 이전 주소로 오는 메일은 버려요.</Sub>
            <Button small kind="ghost" title="메일 받기 끄기" onPress={() => act(() => inboxApi.removeAddress(auth))} />
          </View>
        ) : inbox ? (
          <View style={{ marginTop: 12 }}>
            <Button title="내 전달 주소 만들기" testID="inbox-create" onPress={() => act(() => inboxApi.createAddress(auth))} />
          </View>
        ) : null}
        {error ? <Sub style={{ marginTop: 8, color: C.spent }}>{error}</Sub> : null}
      </Card>

      {user && inbox?.address ? (
        <Card>
          <H>전달하는 방법</H>
          <Sub>• 메일 하나씩: 예약 확인 메일을 열고 ‘전달’을 눌러 위 주소로 보내세요.</Sub>
          <Sub>• Gmail 자동 전달: Gmail 설정 → 전달 및 POP/IMAP → 전달 주소 추가에 위 주소를 넣으세요. Gmail이 보내는 확인 코드가 아래 ‘받은 예약’에 나타나요. 그다음 필터에서 예약 사이트 주소(agoda.com, booking.com 등)만 골라 전달하게 하세요.</Sub>
          <Sub>• 메일 계정 비밀번호는 묻지 않아요. 전달한 메일만 읽어요.</Sub>
        </Card>
      ) : null}

      {user && inbox?.enabled ? (
        <Card>
          <Row>
            <H>받은 예약</H>
            <Button small kind="ghost" title={loading ? '불러오는 중' : '새로고침'} onPress={load} disabled={loading} />
          </Row>
          {inbox.items.length === 0 ? <Empty text="아직 받은 예약 메일이 없어요" /> : null}
          {inbox.items.map((it) => (
            <View key={it.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, marginTop: 10, gap: 8 }} testID="inbox-item">
              {it.forwardingCode ? (
                <>
                  <Text style={[s.body, { fontWeight: '700' }]}>Gmail 자동 전달 확인 코드</Text>
                  <Text selectable style={[s.body, s.num, { fontSize: 20 }]}>
                    {it.forwardingCode}
                  </Text>
                  <Sub>Gmail 설정 화면에 이 코드를 넣으면 자동 전달이 켜져요.</Sub>
                  <Row style={{ gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button kind="secondary" title="코드 복사" onPress={() => Clipboard.setStringAsync(it.forwardingCode!)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button kind="ghost" title="다 했어요" onPress={() => act(() => inboxApi.remove(auth, it.id))} />
                    </View>
                  </Row>
                </>
              ) : it.booking ? (
                <>
                  <BookingSummary b={it.booking} />
                  <Row style={{ gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button title="추가" testID="inbox-add" onPress={() => add(it)} disabled={it.booking.amount == null} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button kind="ghost" title="버리기" onPress={() => act(() => inboxApi.remove(auth, it.id))} />
                    </View>
                  </Row>
                  {it.booking.manageUrl ? <Button small kind="ghost" title={`${it.booking.providerName}에서 예약 보기`} onPress={() => Linking.openURL(it.booking!.manageUrl!)} /> : null}
                </>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <H>메일 붙여넣기</H>
        <Sub>예약 확인 메일의 제목과 본문을 복사해 붙여넣어도 돼요. 이 휴대폰 안에서만 읽어요.</Sub>
        <View style={{ marginTop: 10, gap: 8 }}>
          <Field label="제목 (있으면)" value={subject} onChangeText={setSubject} placeholder="[아고다] 예약 확정 - 신주쿠 호텔" testID="booking-subject" />
          <Field label="본문" value={body} onChangeText={setBody} multiline style={[s.input, { minHeight: 110, paddingTop: 10, textAlignVertical: 'top' }]} placeholder={'예약 번호: 1234567890\n체크인: 2026년 12월 10일\n총 결제 금액 KRW 612,400'} testID="booking-body" />
        </View>
        {pasted ? (
          pasted.ignoredReason ? (
            <Sub style={{ marginTop: 8, color: C.spent }}>{pasted.ignoredReason}</Sub>
          ) : (
            <View style={{ marginTop: 10, gap: 8 }}>
              <BookingSummary b={pasted} />
              <Button
                title="이 예약 추가"
                testID="booking-add"
                disabled={pasted.amount == null}
                onPress={() => {
                  applyBooking(pasted);
                  setSubject('');
                  setBody('');
                }}
              />
            </View>
          )
        ) : null}
      </Card>
    </Screen>
  );
}
