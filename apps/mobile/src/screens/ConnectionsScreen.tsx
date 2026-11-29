/**
 * S-12 계정 연결 (MCP 등록처럼 사이트·카드사 계정을 미리 연결)
 * - 공식 로그인(OAuth)·토큰이 있으면 그 방식만 제안하고, 없을 때만 아이디·비밀번호
 * - 비밀번호·토큰은 이 휴대폰 보안 저장소(Keychain/Keystore)에만 저장, 서버에는 연결 기록만
 * - 금융기관(카드사·은행) 비밀번호 연결은 별도 동의
 */
import React, { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { ConnectionPolicyError, FINANCIAL_KINDS, allowedAuthMethods, preferredAuthMethod, type AuthMethod, type ServiceConnector } from '@travel-one/core';
import { useApp } from '../store';
import { dateLabel } from '../format';
import { Button, Card, Chip, Empty, Field, H, Row, Screen, Segmented, Sub, Toggle, s } from '../ui/kit';
import { C } from '../ui/theme';

const AUTH_LABEL: Record<AuthMethod, string> = {
  oauth2: '공식 로그인',
  api_token: '연동 토큰',
  password: '아이디·비밀번호',
  link_only: '바로가기만',
};

const KIND_LABEL: Record<string, string> = {
  booking_platform: '예약',
  airline: '항공',
  hotel: '숙박',
  transport: '교통',
  activity: '입장권',
  payment_app: '결제 앱',
  email: '메일',
  card_issuer: '카드사',
  bank: '은행',
  other: '기타',
};

function mask(id: string): string {
  const [u, d] = id.split('@');
  const m = u.length <= 2 ? u[0] + '*' : u.slice(0, 2) + '*'.repeat(Math.min(4, u.length - 2));
  return d ? `${m}@${d}` : m;
}

function ConnectForm({ c, onDone }: { c: ServiceConnector; onDone: () => void }) {
  const { connections, refresh, showToast, ledger } = useApp();
  // 비밀번호보다 안전한 방식이 있으면 비밀번호는 아예 고를 수 없게 한다
  const best = preferredAuthMethod(c);
  const methods = allowedAuthMethods(c).filter((m) => m !== 'password' || best === 'password');
  const [method, setMethod] = useState<AuthMethod>(best);
  const [user, setUser] = useState('');
  const [secret, setSecret] = useState('');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const financial = FINANCIAL_KINDS.includes(c.kind);

  const submit = async () => {
    setBusy(true);
    try {
      if (method === 'oauth2') {
        // 실제 앱: PKCE로 해당 사이트 로그인 화면을 열고 돌아온 code를 토큰으로 바꾼다.
        // 미리보기: 가상 토큰으로 연결.
        await connections.connect(c.id, { method: 'oauth2', accessToken: `preview-${Date.now()}`, expiresAt: new Date(Date.parse(ledger.now()) + 30 * 864e5).toISOString() }, user ? mask(user) : `${c.name} 계정`);
      } else if (method === 'api_token') {
        await connections.connect(c.id, { method: 'api_token', token: secret }, user ? mask(user) : '토큰 연결');
      } else if (method === 'password') {
        await connections.connect(c.id, { method: 'password', username: user, password: secret }, mask(user), { acknowledgedFinancialRisk: ack });
      } else {
        await connections.connect(c.id, { method: 'link_only' }, '바로가기');
      }
      setSecret('');
      refresh();
      showToast({ text: `${c.name} 연결됨 · ${AUTH_LABEL[method]}` });
      onDone();
    } catch (e) {
      showToast({ text: e instanceof ConnectionPolicyError ? e.message : '연결하지 못했어요' });
    } finally {
      setBusy(false);
    }
  };

  const ready = method === 'oauth2' || method === 'link_only' || (method === 'api_token' ? !!secret : !!user && !!secret && (!financial || ack));

  return (
    <View style={{ marginTop: 12, gap: 10 }}>
      {methods.length > 1 ? <Segmented<AuthMethod> value={method} onChange={setMethod} options={methods.map((m) => ({ value: m, label: AUTH_LABEL[m] }))} /> : null}
      {method === 'oauth2' ? (
        <>
          <Sub>{c.name} 로그인 화면에서 직접 로그인해요. 이 앱은 비밀번호를 보지 않고, 읽기 권한만 받아요{c.oauth ? ` (${c.oauth.scopes.join(', ')})` : ''}.</Sub>
          <Field label="표시할 계정 이름 (선택)" value={user} onChangeText={setUser} autoCapitalize="none" placeholder="예: me@example.com" />
        </>
      ) : null}
      {method === 'api_token' ? (
        <>
          <Sub>{c.name}에서 발급한 연동 토큰을 붙여넣어요. 토큰은 이 휴대폰에만 저장돼요.</Sub>
          <Field label="연동 토큰" value={secret} onChangeText={setSecret} secureTextEntry autoCapitalize="none" />
        </>
      ) : null}
      {method === 'password' ? (
        <>
          <Sub>{c.name}은 공식 로그인 연동을 제공하지 않아 아이디·비밀번호로 연결해요. 이 휴대폰 보안 저장소에만 저장되고 서버로 보내지 않아요.</Sub>
          <Field label="아이디" value={user} onChangeText={setUser} autoCapitalize="none" testID="conn-user" />
          <Field label="비밀번호" value={secret} onChangeText={setSecret} secureTextEntry autoCapitalize="none" testID="conn-pass" />
          {financial ? <Toggle label="금융기관 계정이라는 점을 이해했어요" hint="카드사 아이디·비밀번호는 이 휴대폰에만 저장돼요. 휴대폰 잠금을 꼭 켜 두세요. 카드 번호·CVC·카드 비밀번호는 받지 않아요." value={ack} onChange={setAck} /> : null}
        </>
      ) : null}
      {method === 'link_only' ? <Sub>로그인 없이 사이트 바로가기만 저장해요. 환불·예약 변경 때 해당 페이지로 안내해요.</Sub> : null}
      <Row style={{ gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button kind="secondary" title="취소" onPress={onDone} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title={method === 'oauth2' ? `${c.name} 로그인` : '연결'} onPress={submit} disabled={!ready || busy} testID={`connect-${c.id}`} />
        </View>
      </Row>
    </View>
  );
}

export function ConnectionsScreen() {
  const { connections, refresh, showToast, ledger: l } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const list = connections.list();
  const catalog = connections.catalog();

  return (
    <Screen>
      <Sub>예약 사이트·카드사 계정을 미리 연결해 두면 예약과 결제 내역을 자동으로 가져오고, 환불이나 예약 변경이 필요할 때 바로 그 사이트로 안내해요. 결제·환불·예약 변경은 앱이 대신하지 않아요.</Sub>
      <Card>
        <H>연결된 계정</H>
        {list.length === 0 ? <Empty text="아직 연결한 계정이 없어요" /> : null}
        {list.map((cn) => {
          const c = connections.connector(cn.connectorId);
          return (
            <Row key={cn.connectionId} style={{ paddingVertical: 8, gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontWeight: '700' }]}>{c.name}</Text>
                <Sub>
                  {cn.accountLabel} · {AUTH_LABEL[cn.authMethod]} · {dateLabel(cn.connectedAt, l.trip.utcOffsetMinutes)}
                </Sub>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  <Chip label={cn.status === 'connected' ? '연결됨' : cn.status === 'needs_reauth' ? '다시 로그인 필요' : '해제됨'} tone={cn.status === 'connected' ? 'ok' : 'warn'} />
                  {cn.secretRef ? <Chip label="로그인 정보는 이 휴대폰에만" tone="asset" /> : null}
                </View>
              </View>
              <Button
                small
                kind="ghost"
                title="해제"
                onPress={async () => {
                  await connections.disconnect(cn.connectionId);
                  refresh();
                  showToast({ text: `${c.name} 연결을 해제하고 저장된 로그인 정보를 지웠어요` });
                }}
              />
            </Row>
          );
        })}
      </Card>
      <Card>
        <H>연결할 수 있는 서비스</H>
        {catalog.map((c) => {
          const best = preferredAuthMethod(c);
          const n = list.filter((x) => x.connectorId === c.id).length;
          return (
            <View key={c.id} style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line }}>
              <Row style={{ gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '700' }]}>{c.name}</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    <Chip label={KIND_LABEL[c.kind] ?? c.kind} />
                    <Chip label={`추천: ${AUTH_LABEL[best]}`} tone={best === 'password' ? 'warn' : 'ok'} />
                    {n ? <Chip label={`${n}개 연결됨`} tone="asset" /> : null}
                  </View>
                </View>
                {open === c.id ? null : (
                  <View style={{ gap: 4 }}>
                    <Button small title="연결" onPress={() => setOpen(c.id)} testID={`open-${c.id}`} />
                    <Button small kind="ghost" title="사이트" onPress={() => Linking.openURL(c.homepageUrl)} />
                  </View>
                )}
              </Row>
              {open === c.id ? <ConnectForm c={c} onDone={() => setOpen(null)} /> : null}
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}
