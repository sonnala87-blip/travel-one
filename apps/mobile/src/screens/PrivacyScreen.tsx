/** S-11 데이터·권한 */
import React, { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { PAYMENT_SOURCES, isSourceAvailable, type PaymentSource } from '@travel-one/core';
import { useApp } from '../store';
import { PaymentNotifications } from '../../modules/payment-notifications';
import { SOURCE_LABEL } from '../format';
import { Button, Card, H, Row, Screen, Segmented, Sub, Toggle, s } from '../ui/kit';
import { useRecaps } from '../recaps';
import { C } from '../ui/theme';

const HINT: Partial<Record<PaymentSource, string>> = {
  notification: '카드·결제 앱 알림을 읽어요 (안드로이드)',
  sms: '카드사 결제 문자를 읽어요 (안드로이드, 별도 동의)',
  in_app: '이 앱 안에서 한 결제',
  email: '예약·영수증 메일 (연결한 메일 계정)',
  receipt: '영수증 사진에서 금액을 읽어요',
  statement: '카드 명세서로 확정 금액을 맞춰요',
  bank_api: '공식 금융 연동 (마이데이터 등)',
  manual: '직접 입력은 항상 켜져 있어요',
};

/** 켤 수 없는 출처의 이유 (core SOURCE_AVAILABILITY와 같은 근거). */
function unavailableReason(src: PaymentSource, os: 'android' | 'ios'): string {
  if (src === 'sms') return '문자 자동 읽기는 스토어 권한 정책 검토 전까지 꺼 둬요. 결제 문자를 공유하기로 보내면 등록돼요';
  if (src === 'bank_api') return '공식 제휴·인가를 확인한 뒤 켤 수 있어요. 지금은 계정 연결 화면을 써 주세요';
  if (src === 'notification' && os === 'ios') return 'iOS에서는 다른 앱의 알림을 읽을 수 없어요. 영수증·명세서·메일로 보완해요';
  return '이 기기에서는 지원하지 않아요';
}

type Scope = 'shared_only' | 'all' | 'none';

export function PrivacyScreen() {
  const { ledger: l, refresh, showToast, reset } = useApp();
  const os: 'android' | 'ios' = Platform.OS === 'ios' ? 'ios' : 'android';
  const [wipeStep, setWipeStep] = useState(0);
  const recaps = useRecaps();
  const consents = l.consentList();

  const setConsent = (src: PaymentSource, on: boolean) => {
    if (on) {
      l.grantConsent(src);
      showToast({ text: `${SOURCE_LABEL[src]} 수집을 켰어요` });
    } else {
      const n = l.revokeConsent(src);
      // 기기 알림 대기열·고른 앱 목록도 지운다
      if (src === 'notification') PaymentNotifications.clearAll();
      showToast({ text: `${SOURCE_LABEL[src]} 수집을 멈추고 원문 ${n}건을 지웠어요. 등록된 거래는 그대로 둬요` });
    }
    refresh();
  };

  return (
    <Screen>
      <Card>
        <H>결제 정보 수집</H>
        <Sub style={{ marginBottom: 8 }}>끄면 바로 수집을 멈추고, 그 출처의 원문(알림·문자 내용)을 지워요. 카드 전체 번호·CVC·비밀번호는 어떤 경우에도 저장하지 않아요.</Sub>
        {PAYMENT_SOURCES.map((src) => {
          const available = isSourceAvailable(src, os);
          const always = src === 'manual';
          return (
            <Toggle
              key={src}
              label={SOURCE_LABEL[src] ?? src}
              hint={available ? HINT[src] : unavailableReason(src, os)}
              value={available && consents[src]}
              disabled={!available || always}
              onChange={(v) => setConsent(src, v)}
            />
          );
        })}
      </Card>
      <Card>
        <H>경로 추천 개선</H>
        <Toggle
          label="여행 돌아보기를 익명으로 경로 개선에 쓰기"
          hint="새 돌아보기에서 이 스위치가 기본으로 켜져요 (돌아보기마다 따로 끌 수 있어요). 장소·분류·시간대와 바꾼 이유만 이름 없이 모으고, 금액·메모·후기 글·사진은 보내지 않아요."
          value={recaps.shareDefault}
          onChange={recaps.setShareDefault}
        />
      </Card>
      <Card>
        <H>동행자 공유 범위</H>
        <Segmented<Scope>
          value={l.privacy.shareScope}
          onChange={(v) => {
            l.privacy.shareScope = v;
            refresh();
          }}
          options={[
            { value: 'shared_only', label: '공동 경비만' },
            { value: 'all', label: '전체' },
            { value: 'none', label: '공유 안 함' },
          ]}
        />
        <Sub style={{ marginTop: 8 }}>개인 지출 내역은 기본으로 동행자에게 보이지 않아요.</Sub>
      </Card>
      <Card>
        <H>원문 보존 기간</H>
        <Segmented<string>
          value={String(l.privacy.rawRetentionDays)}
          onChange={(v) => {
            l.privacy.rawRetentionDays = Number(v);
            const n = l.applyRetention();
            refresh();
            showToast({ text: `보존 기간을 ${v}일로 바꿨어요${n ? ` · 지난 원문 ${n}건 삭제` : ''}` });
          }}
          options={[
            { value: '7', label: '7일' },
            { value: '30', label: '30일' },
            { value: '90', label: '90일' },
          ]}
        />
        <Sub style={{ marginTop: 8 }}>거래 기록은 남고, 알림·문자 원문만 기간이 지나면 지워요.</Sub>
      </Card>
      <Card style={{ borderColor: wipeStep ? C.spent : C.line }}>
        <H>결제 정보 전체 삭제</H>
        <Sub>거래·원문·영수증·지갑 잔액을 모두 지워요. 예산과 일정 설정은 남아요. 되돌릴 수 없어요.</Sub>
        {wipeStep === 0 ? (
          <View style={{ marginTop: 10 }}>
            <Button kind="secondary" title="삭제하기" onPress={() => setWipeStep(1)} />
          </View>
        ) : (
          <View style={{ marginTop: 10, gap: 8 }}>
            <Text style={[s.body, { color: C.spent, fontWeight: '700' }]}>정말 지울까요? 거래 {l.list().length}건이 사라져요.</Text>
            <Row style={{ gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button kind="secondary" title="취소" onPress={() => setWipeStep(0)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  kind="danger"
                  title="모두 삭제"
                  testID="wipe-confirm"
                  onPress={() => {
                    l.wipePaymentData();
                    PaymentNotifications.clearAll();
                    setWipeStep(0);
                    refresh();
                    showToast({ text: '결제 정보를 모두 지웠어요' });
                  }}
                />
              </View>
            </Row>
          </View>
        )}
      </Card>
      <Button kind="ghost" title="미리보기 데이터로 되돌리기" onPress={reset} />
    </Screen>
  );
}
