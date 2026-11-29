/** 동행자와 여행 공유: 서버에 올리기, 동행자별 초대 코드, 동기화 상태 (동행·정산 화면 위) */
import React, { useState } from 'react';
import { Share, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import { Button, Card, Chip, H, Row, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import type { Nav } from '../navigation';

const ago = (iso?: string) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.round(m / 60)}시간 전`;
};

export function ShareCard() {
  const { ledger: l, activeTripId, user, share, remoteOf, syncStatusOf, trips } = useApp();
  const nav = useNavigation<Nav>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const remote = remoteOf(activeTripId);
  const st = syncStatusOf(activeTripId);
  const sample = trips.find((t) => t.id === activeTripId)?.sample;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '요청을 처리하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const invite = (memberId: string | null) =>
    run(async () => {
      const inv = await share.createInvite(activeTripId!, memberId);
      setCodes((c) => ({ ...c, [memberId ?? 'new']: inv.code }));
    });

  const sendCode = (code: string, who?: string) => {
    const text = `Travel One에서 ‘${l.trip.name}’ 여행 경비를 같이 봐요.${who ? ` (${who} 자리)` : ''} 앱의 내 여행 → 초대 코드로 참여에 이 코드를 넣어 주세요: ${code}`;
    Share.share({ message: text }).catch(() => Clipboard.setStringAsync(text));
  };

  if (sample)
    return (
      <Card>
        <H>동행자와 공유</H>
        <Sub>예시 여행은 공유할 수 없어요. 직접 만든 여행에서 동행자를 초대할 수 있어요.</Sub>
      </Card>
    );

  if (!user)
    return (
      <Card>
        <H>동행자와 공유</H>
        <Sub>로그인하면 이 여행을 동행자와 함께 보고, 각자 쓴 돈이 모여 정산돼요.</Sub>
        <View style={{ marginTop: 10 }}>
          <Button kind="secondary" title="로그인하기" onPress={() => nav.navigate('Account')} />
        </View>
      </Card>
    );

  if (!remote)
    return (
      <Card>
        <H>동행자와 공유</H>
        <Sub>이 여행을 서버에 올리면 초대 코드로 동행자를 부를 수 있어요. 동행자가 쓴 돈도 이 여행에 모이고, 휴대폰을 바꿔도 여행이 남아요.</Sub>
        <View style={{ marginTop: 10 }}>
          <Button title={busy ? '올리는 중' : '공유 시작하기'} disabled={busy} onPress={() => run(() => share.shareTrip(activeTripId!))} testID="share-start" />
        </View>
        {error ? <Sub style={{ color: C.spent, marginTop: 6 }}>{error}</Sub> : null}
      </Card>
    );

  const joined = (id: string) => id === l.userId || remote.joined.includes(id);
  const placeholders = l.trip.members.filter((m) => !joined(m.id));
  const tone = st?.state === 'error' ? 'warn' : st?.state === 'offline' ? 'review' : 'ok';
  const label = st?.state === 'syncing' ? '맞추는 중' : st?.state === 'offline' ? '오프라인 · 연결되면 보내요' : st?.state === 'error' ? '동기화 문제' : `동기화됨 ${ago(st?.at ?? remote.syncedAt)}`;

  return (
    <Card>
      <Row>
        <H>동행자와 공유 중</H>
        <Chip label={label} tone={tone} />
      </Row>
      {st?.state === 'error' && st.message ? <Sub style={{ color: C.spent }}>{st.message}</Sub> : null}
      {l.trip.members.map((m) => (
        <View key={m.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8 }}>
          <Row>
            <Text style={[s.body, { flex: 1 }]}>
              {m.name}
              {m.id === l.userId ? ' (나)' : ''}
            </Text>
            {joined(m.id) ? <Chip label="참여함" tone="ok" /> : codes[m.id] ? null : <Button small kind="secondary" title="초대 코드" onPress={() => invite(m.id)} disabled={busy} testID={`invite-${m.id}`} />}
          </Row>
          {codes[m.id] ? (
            <Row style={{ marginTop: 6 }}>
              <Text selectable style={[s.body, s.num, { fontSize: 20, letterSpacing: 2 }]} testID={`code-${m.id}`}>
                {codes[m.id]}
              </Text>
              <Button small kind="ghost" title="보내기" onPress={() => sendCode(codes[m.id], m.name)} />
            </Row>
          ) : null}
        </View>
      ))}
      <View style={{ marginTop: 8, gap: 6 }}>
        {codes.new ? (
          <Row>
            <Text selectable style={[s.body, s.num, { fontSize: 20, letterSpacing: 2 }]} testID="code-new">
              {codes.new}
            </Text>
            <Button small kind="ghost" title="보내기" onPress={() => sendCode(codes.new)} />
          </Row>
        ) : (
          <Button small kind="ghost" title="새 동행자 초대 코드" onPress={() => invite(null)} disabled={busy} />
        )}
        <Sub>{placeholders.length ? '이름만 적어 둔 동행자를 초대하면, 그 사람 자리로 적어 둔 결제를 이어받아요. ' : ''}코드는 7일 동안 한 번 쓸 수 있어요.</Sub>
        <Button small kind="ghost" title="지금 맞추기" onPress={() => share.sync(activeTripId!)} disabled={st?.state === 'syncing'} testID="sync-now" />
      </View>
      {error ? <Sub style={{ color: C.spent, marginTop: 6 }}>{error}</Sub> : null}
    </Card>
  );
}

/** 초대 코드로 참여 + 다른 휴대폰의 공유 여행 받기 (내 여행 화면) */
export function JoinCard() {
  const { user, share, hasTrips } = useApp();
  const nav = useNavigation<Nav>();
  const [code, setCode] = useState('');
  const [peek, setPeek] = useState<null | { name: string; invitedBy: string; memberName: string | null; startDate: string; days: number }>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user)
    return (
      <Card>
        <H>초대 코드로 참여</H>
        <Sub>로그인하면 동행자가 보낸 초대 코드로 여행에 들어갈 수 있어요.</Sub>
      </Card>
    );

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '요청을 처리하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <H>초대 코드로 참여</H>
      <View style={{ marginTop: 8 }}>
        <Text style={s.label}>초대 코드 8자</Text>
        <Row style={{ gap: 8 }}>
          <View style={{ flex: 1 }}>
            <TextInputLike value={code} onChange={(v) => (setCode(v), setPeek(null))} />
          </View>
          <Button small kind="secondary" title="확인" disabled={busy || code.replace(/[^a-z0-9]/gi, '').length < 8} onPress={() => run(async () => setPeek(await share.peekInvite(code)))} testID="join-peek" />
        </Row>
      </View>
      {peek ? (
        <View style={{ marginTop: 8, gap: 6 }}>
          <Text style={[s.body, { fontWeight: '700' }]}>{peek.name}</Text>
          <Sub>
            {peek.invitedBy}님의 초대{peek.memberName ? ` · ${peek.memberName} 자리로 들어가요` : ''} · {peek.startDate} 출발 {peek.days}일
          </Sub>
          <Button
            title="이 여행에 참여"
            disabled={busy}
            testID="join-accept"
            onPress={() =>
              run(async () => {
                const name = await share.joinByCode(code);
                setCode('');
                setPeek(null);
                setMsg(`${name}에 참여했어요`);
                // 첫 여행이면 화면 묶음이 바뀌며 홈으로 간다
                if (hasTrips) nav.navigate('Tabs');
              })
            }
          />
        </View>
      ) : null}
      <View style={{ marginTop: 10 }}>
        <Button
          small
          kind="ghost"
          title="다른 휴대폰의 공유 여행 받기"
          disabled={busy}
          onPress={() =>
            run(async () => {
              const n = await share.fetchShared();
              setMsg(n ? `여행 ${n}개를 받았어요` : '새로 받을 여행이 없어요');
            })
          }
        />
      </View>
      {msg ? <Sub style={{ marginTop: 6 }}>{msg}</Sub> : null}
    </Card>
  );
}

function TextInputLike({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <TextInput value={value} onChangeText={(v) => onChange(v.toUpperCase())} autoCapitalize="characters" autoCorrect={false} placeholder="ABCD2345" placeholderTextColor="#9aa3ae" style={[s.input, { letterSpacing: 2 }]} testID="join-code" maxLength={12} />;
}
