/** 내 계정: 로그인 상태, 기기 저장 상태, 로그아웃 */
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { API_URL } from '../api';
import { useApp } from '../store';
import { Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '아직 없음');

export function AccountScreen() {
  const { user, setUser, setGuest, auth, savedAt, showToast, ledger } = useApp();
  const [busy, setBusy] = useState(false);

  const out = async (all: boolean) => {
    setBusy(true);
    try {
      if (all) await auth.logoutEverywhere();
      else await auth.logout();
      setUser(null);
      setGuest(false);
      showToast({ text: all ? '모든 기기에서 로그아웃했어요' : '로그아웃했어요' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <H>계정</H>
        {user ? (
          <>
            <Text style={[s.body, { fontWeight: '700' }]}>{user.name}</Text>
            <Sub>{user.email}</Sub>
            <View style={{ gap: 8, marginTop: 12 }}>
              <Button kind="secondary" title="로그아웃" onPress={() => out(false)} disabled={busy} testID="logout" />
              <Button kind="ghost" title="모든 기기에서 로그아웃" onPress={() => out(true)} disabled={busy} />
            </View>
          </>
        ) : (
          <>
            <Sub>로그인하지 않았어요. 로그인하면 동행자와 공동 경비를 나누고, 휴대폰을 바꿔도 이어서 쓸 수 있어요.</Sub>
            <View style={{ marginTop: 12 }}>
              <Button title="로그인·가입" onPress={() => setGuest(false)} testID="go-login" />
            </View>
          </>
        )}
      </Card>
      <Card>
        <H>저장</H>
        <Row style={{ paddingVertical: 4 }}>
          <Sub>이 기기에 마지막 저장</Sub>
          <Text style={s.body}>{fmt(savedAt)}</Text>
        </Row>
        <Row style={{ paddingVertical: 4 }}>
          <Sub>저장된 거래</Sub>
          <Text style={s.body}>{ledger.list({ includeDeleted: true }).length}건</Text>
        </Row>
        <Sub style={{ marginTop: 6 }}>결제 기록은 바뀔 때마다 이 기기에 바로 저장돼요. 비밀번호·카드사 로그인 정보는 휴대폰 보안 저장소에만 있어요. 서버와 여행 동기화는 다음 단계에 붙여요.</Sub>
      </Card>
      <Sub>서버: {API_URL}</Sub>
    </Screen>
  );
}
