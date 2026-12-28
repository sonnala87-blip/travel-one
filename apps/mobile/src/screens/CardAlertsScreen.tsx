/** 카드 결제 알림 읽기 설정 (안드로이드) + 알림 문구 붙여넣기 (모든 기기) */
import React, { useEffect, useState } from 'react';
import { AppState, Platform, Text, View } from 'react-native';
import { PaymentNotifications, isSupported, type CandidateApp } from '../../modules/payment-notifications';
import { parseAlert } from '../cardAlerts';
import { useApp } from '../store';
import { money } from '../format';
import { Banner, Button, Card, Chip, Empty, Field, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';

export function CardAlertsScreen() {
  const { ledger: l, ingest, alertCandidatesVersion } = useApp();
  const [later, setLater] = useState(false);
  const [granted, setGranted] = useState(() => PaymentNotifications.isPermissionGranted());
  const [allowed, setAllowed] = useState<string[]>(() => PaymentNotifications.getAllowedPackages());
  const [candidates, setCandidates] = useState<CandidateApp[]>(() => PaymentNotifications.getCandidates());
  const [paste, setPaste] = useState('');
  const consentOn = l.privacy.consents.notification;

  // 설정 화면에서 돌아오면 권한 다시 확인
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        setGranted(PaymentNotifications.isPermissionGranted());
        setCandidates(PaymentNotifications.getCandidates());
      }
    });
    return () => sub.remove();
  }, []);
  useEffect(() => setCandidates(PaymentNotifications.getCandidates()), [alertCandidatesVersion]);

  const toggleApp = (pkg: string, on: boolean) => {
    const next = on ? [...new Set([...allowed, pkg])] : allowed.filter((p) => p !== pkg);
    PaymentNotifications.setAllowedPackages(next);
    setAllowed(next);
  };

  const parsed = paste.trim() ? parseAlert(paste.trim()) : null;

  return (
    <Screen>
      <Card>
        <H>카드 결제 알림 자동 등록</H>
        {isSupported ? (
          <>
            <Sub>카드사·결제 앱이 보내는 결제 알림을 읽어 바로 등록해요. 결제처럼 보이는 알림만 보고, 인증번호·광고·청구 안내는 읽자마자 버려요. 알림 내용은 이 휴대폰 안에서만 분석하고 서버로 보내지 않아요.</Sub>
            <Row style={{ marginTop: 12 }}>
              <Text style={s.body}>알림 접근 권한</Text>
              <Chip label={granted ? '켜짐' : '꺼짐'} tone={granted ? 'ok' : 'warn'} />
            </Row>
            {!granted && !later ? (
              <View style={{ marginTop: 12, gap: 10 }} testID="listener-guide">
                <View style={{ backgroundColor: C.soft, borderRadius: 12, padding: 12, gap: 4 }}>
                  <Text style={[s.body, { fontWeight: '800' }]}>왜 필요한가요?</Text>
                  <Sub>카드를 쓰면 오는 결제 알림을 보고 지출을 저절로 적으려고요. 직접 입력할 필요가 없어져요.</Sub>
                  <Text style={[s.body, { fontWeight: '800', marginTop: 6 }]}>읽는 것</Text>
                  <Sub>✓ 고른 카드사·결제 앱 알림의 금액·가게 이름·시각·카드 끝 4자리</Sub>
                  <Text style={[s.body, { fontWeight: '800', marginTop: 6 }]}>읽지 않는 것</Text>
                  <Sub>✕ 메신저·문자 대화, 인증번호, 광고, 전체 카드번호. 결제가 아닌 알림은 읽자마자 버리고, 서버로 보내지 않아요. 언제든 끌 수 있어요.</Sub>
                </View>
                <View style={{ gap: 4 }}>
                  <Text style={[s.body, { fontWeight: '800' }]}>이렇게 켜요</Text>
                  <Sub>1. 아래 버튼을 누르면 휴대폰 설정의 ‘알림 접근’ 화면이 열려요</Sub>
                  <Sub>2. 목록에서 ‘Travel One’을 찾아 스위치를 켜요</Sub>
                  <Sub>3. ‘허용’을 누르고 뒤로 가기로 이 화면에 돌아오면 끝이에요</Sub>
                </View>
                <Button title="설정에서 알림 접근 켜기" onPress={() => PaymentNotifications.openPermissionSettings()} testID="open-listener-settings" />
                <Button kind="ghost" title="나중에 하기 (알림 문구 붙여넣기·명세서로 쓰기)" onPress={() => setLater(true)} testID="listener-later" />
              </View>
            ) : !granted ? (
              <Sub style={{ marginTop: 8 }}>알림 접근이 꺼져 있어요. 아래에 알림 문구를 붙여넣거나 ‘명세서 올리기’로도 결제를 넣을 수 있어요.</Sub>
            ) : null}
            {!consentOn ? <Banner text="데이터·권한에서 ‘카드 알림’ 수집이 꺼져 있어 알림이 와도 등록하지 않아요" /> : null}
          </>
        ) : (
          <Sub>
            {Platform.OS === 'ios'
              ? 'iOS는 다른 앱의 알림을 읽을 수 없어요. 아래에 알림 문구를 붙여넣거나 카드 명세서를 올려 주세요.'
              : Platform.OS === 'web'
                ? '웹 미리보기에서는 알림을 읽을 수 없어요. 아래에 알림 문구를 붙여넣어 시험해 볼 수 있어요.'
                : '이 앱 빌드에는 알림 읽기 모듈이 없어요 (Expo Go). 개발 빌드로 설치하면 쓸 수 있어요.'}
          </Sub>
        )}
      </Card>

      {isSupported ? (
        <Card>
          <H>읽을 앱 고르기</H>
          <Sub>결제처럼 보이는 알림을 보낸 앱이 여기에 나타나요. 켠 앱의 알림만 결제로 등록해요. 아직 고르지 않은 앱은 이름만 기록하고 알림 내용은 저장하지 않아요.</Sub>
          {candidates.length === 0 ? <Empty text="아직 결제 알림을 보낸 앱이 없어요. 카드를 한 번 쓰면 여기에 나타나요" /> : null}
          {candidates
            .sort((a, b) => b.count - a.count)
            .map((c) => (
              <Toggle key={c.packageName} label={c.label} hint={`결제처럼 보이는 알림 ${c.count}번`} value={allowed.includes(c.packageName)} onChange={(v) => toggleApp(c.packageName, v)} />
            ))}
        </Card>
      ) : null}

      <Card>
        <H>알림 문구 붙여넣기</H>
        <Sub>결제 알림이나 결제 문자를 복사해 붙여넣으면 바로 읽어 등록해요.</Sub>
        <View style={{ marginTop: 10 }}>
          <Field label="알림 문구" value={paste} onChangeText={setPaste} multiline style={[s.input, { minHeight: 90, paddingTop: 10, textAlignVertical: 'top' }]} placeholder="예: [신한카드] 1234 해외승인 JPY 3,000 12/11 12:00 로손신주쿠점" testID="alert-paste" />
        </View>
        {parsed ? (
          parsed.signal ? (
            <View style={{ marginTop: 10, gap: 4 }}>
              <Row>
                <Text style={[s.body, { fontWeight: '700', flex: 1 }]}>{parsed.signal.merchantName}</Text>
                <Text style={[s.body, s.num]}>{money(parsed.signal.amount, parsed.signal.currency)}</Text>
              </Row>
              <Sub>
                {[parsed.issuer, parsed.signal.maskedCard ? `카드 끝 ${parsed.signal.maskedCard}` : null, parsed.signal.kind === 'cancel' ? '취소' : parsed.signal.kind === 'refund' ? '환불' : '승인', parsed.signal.occurredAt.slice(5, 16).replace('T', ' ')].filter(Boolean).join(' · ')}
              </Sub>
              {parsed.confidence < 0.7 ? <Sub style={{ color: C.scheduled }}>확실하지 않은 부분이 있어 ‘확인 필요’로 들어가요 ({parsed.missing.join(', ')})</Sub> : null}
              <View style={{ marginTop: 8 }}>
                <Button
                  title="이 결제 등록"
                  testID="alert-ingest"
                  onPress={() => {
                    ingest({ ...parsed.signal!, source: 'notification' });
                    setPaste('');
                  }}
                />
              </View>
            </View>
          ) : (
            <Sub style={{ marginTop: 8, color: C.spent }}>{parsed.ignoredReason ?? '금액을 찾지 못했어요'}</Sub>
          )
        ) : null}
      </Card>
    </Screen>
  );
}
