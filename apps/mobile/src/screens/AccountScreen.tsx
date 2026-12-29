/** 내 계정: 로그인 상태, 로그인 방법(소셜 연결·비밀번호), 기기 저장 상태, 로그아웃 */
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { API_URL, loginApi, type LoginMethods, type SocialProvider } from '../api';
import { PROVIDERS, SOCIAL_ENABLED, SOCIAL_MOCK, providerName, providerToken } from '../socialAuth';
import { useApp } from '../store';
import { Button, Card, Chip, Field, H, Row, Screen, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '아직 없음');

export function AccountScreen() {
  const { user, setUser, setGuest, auth, savedAt, showToast, ledger, trips, deleteTrip } = useApp();
  const [busy, setBusy] = useState(false);
  const [delStep, setDelStep] = useState<0 | 1>(0);
  const [wipeLocal, setWipeLocal] = useState(true);
  const [delErr, setDelErr] = useState<string | null>(null);

  const removeAccount = async () => {
    setBusy(true);
    setDelErr(null);
    try {
      const r = await auth.deleteAccount();
      if (wipeLocal) for (const t of [...trips]) deleteTrip(t.id);
      setUser(null);
      setGuest(false);
      setDelStep(0);
      showToast({ text: `계정을 지웠어요${r.leftSharedTrips ? ` · 같이 쓰던 여행 ${r.leftSharedTrips}개에서는 내 결제 기록만 지웠어요` : ''}` });
    } catch (e) {
      setDelErr((e as Error).message || '지우지 못했어요. 인터넷을 확인하고 다시 해 주세요');
    } finally {
      setBusy(false);
    }
  };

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
            <Sub>{user.email ?? '이메일 없음 (소셜 로그인)'}</Sub>
            <View style={{ gap: 8, marginTop: 12 }}>
              <Button kind="secondary" title="로그아웃" onPress={() => out(false)} disabled={busy} testID="logout" />
              <Button kind="ghost" title="모든 기기에서 로그아웃" onPress={() => out(true)} disabled={busy} />
            </View>
            <View style={{ marginTop: 16, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, gap: 8 }} testID="delete-account">
              {delStep === 0 ? (
                <Button kind="ghost" title="계정 삭제" onPress={() => setDelStep(1)} disabled={busy} testID="delete-account-open" />
              ) : (
                <>
                  <Text style={[s.body, { fontWeight: '800', color: C.spent }]}>계정을 지울까요? 되돌릴 수 없어요</Text>
                  <Sub>로그인 정보, 데이터·권한 설정, 계정 연결, 예약 메일 주소, 혼자 쓰던 여행이 서버에서 모두 지워져요. 동행자와 같이 쓰던 여행에서는 내 결제 기록만 지우고 내 자리는 '탈퇴한 동행자'로 남아요.</Sub>
                  <Toggle label="이 휴대폰에 저장된 여행도 지우기" value={wipeLocal} onChange={setWipeLocal} />
                  {delErr ? <Sub style={{ color: C.spent }}>{delErr}</Sub> : null}
                  <Button title="계정 영구 삭제" onPress={removeAccount} disabled={busy} testID="delete-account-confirm" />
                  <Button kind="ghost" title="취소" onPress={() => setDelStep(0)} disabled={busy} />
                </>
              )}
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
      {user ? <LoginMethodsCard /> : null}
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
        <Sub style={{ marginTop: 6 }}>결제 기록은 바뀔 때마다 이 기기에 바로 저장돼요. 비밀번호·카드사 로그인 정보는 휴대폰 보안 저장소에만 있어요. 동행자와 공유한 여행은 서버와도 맞춰요.</Sub>
      </Card>
      <Sub>서버: {API_URL}</Sub>
    </Screen>
  );
}

function LoginMethodsCard() {
  const { auth, setUser, showToast } = useApp();
  const [m, setM] = useState<LoginMethods | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');

  const load = useCallback(() => {
    loginApi
      .methods(auth)
      .then(setM)
      .catch((e) => setErr(e instanceof Error ? e.message : '불러오지 못했어요'));
  }, [auth]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '요청을 처리하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const link = (p: SocialProvider) =>
    run(async () => {
      setM(await loginApi.link(auth, p, await providerToken(p)));
      showToast({ text: `${providerName(p)} 로그인을 연결했어요` });
    });
  const unlink = (p: SocialProvider) =>
    run(async () => {
      setM(await loginApi.unlink(auth, p));
      showToast({ text: `${providerName(p)} 연결을 끊었어요` });
    });
  const savePw = () =>
    run(async () => {
      setUser(await auth.changePassword(m?.password ? cur : undefined, next));
      setCur('');
      setNext('');
      setPwOpen(false);
      load();
      showToast({ text: '비밀번호를 바꿨어요. 다른 기기에서는 로그아웃됐어요' });
    });

  if (!m) return <Card>{err ? <Sub style={{ color: C.spent }}>{err}</Sub> : <Sub>로그인 방법을 불러오는 중</Sub>}</Card>;

  return (
    <Card>
      <H>로그인 방법</H>
      {PROVIDERS.map((p) => {
        const id = m.identities.find((i) => i.provider === p.id);
        if (!SOCIAL_ENABLED && !id) return null;
        return (
          <Row key={p.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.body}>{p.name}</Text>
              {id?.email ? <Sub>{id.email}</Sub> : null}
            </View>
            {id ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Chip label="연결됨" tone="ok" />
                <Button small kind="ghost" title="끊기" onPress={() => unlink(p.id)} disabled={busy} testID={`unlink-${p.id}`} />
              </View>
            ) : (
              <Button small kind="secondary" title="연결" onPress={() => link(p.id)} disabled={busy} testID={`link-${p.id}`} />
            )}
          </Row>
        );
      })}
      <Row style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={s.body}>이메일·비밀번호</Text>
          <Sub>{m.password ? m.email ?? '' : m.email ? '비밀번호를 설정하면 이메일로도 로그인할 수 있어요' : '이메일 없이 가입해 비밀번호를 쓸 수 없어요'}</Sub>
        </View>
        {m.email ? <Button small kind="secondary" title={m.password ? '바꾸기' : '설정'} onPress={() => setPwOpen((v) => !v)} disabled={busy} testID="pw-open" /> : null}
      </Row>
      {pwOpen ? (
        <View style={{ gap: 8, marginTop: 4 }}>
          {m.password ? <Field label="지금 비밀번호" value={cur} onChangeText={setCur} secureTextEntry autoCapitalize="none" autoComplete="current-password" testID="pw-current" /> : null}
          <Field label="새 비밀번호 (8자 이상)" value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" autoComplete="new-password" testID="pw-new" />
          <Button title="저장" onPress={savePw} disabled={busy || next.length < 8 || (m.password && !cur)} testID="pw-save" />
          <Sub>바꾸면 다른 기기에서는 모두 로그아웃돼요.</Sub>
        </View>
      ) : null}
      {err ? <Sub style={{ color: C.spent, marginTop: 6 }}>{err}</Sub> : null}
      {SOCIAL_MOCK ? <Sub style={{ marginTop: 6 }}>소셜 로그인은 테스트용이에요. 실제 계정 연결은 출시 전에 붙여요.</Sub> : null}
    </Card>
  );
}
