/** 로그인·가입 (이메일, 카카오·애플·구글) + 비밀번호 재설정. */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, type SocialProvider } from '../api';
import { PROVIDERS, SOCIAL_ENABLED, SOCIAL_MOCK, providerToken } from '../socialAuth';
import { useApp } from '../store';
import { Button, Card, Field, H, Segmented, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';

type Mode = 'login' | 'signup';

const message = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof Error ? e.message : fallback);

export function SocialButtons({ onPick, disabled }: { onPick: (p: SocialProvider) => void; disabled?: boolean }) {
  return (
    <View style={{ gap: 8 }}>
      {PROVIDERS.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => onPick(p.id)}
          disabled={disabled}
          accessibilityRole="button"
          testID={`social-${p.id}`}
          style={({ pressed }) => ({ backgroundColor: p.bg, borderColor: p.border ?? p.bg, borderWidth: 1, borderRadius: 12, paddingVertical: 13, alignItems: 'center', opacity: disabled ? 0.5 : pressed ? 0.8 : 1 })}
        >
          <Text style={{ color: p.fg, fontSize: 16, fontWeight: '600' }}>{p.title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function LoginScreen() {
  const { auth, setUser, setGuest } = useApp();
  const [mode, setMode] = useState<Mode>('login');
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(message(e, fallback));
    } finally {
      setBusy(false);
    }
  };

  const done = (u: Awaited<ReturnType<typeof auth.login>>) => {
    setPassword('');
    setUser(u);
    setGuest(false);
  };

  const submit = () => run(async () => done(mode === 'login' ? await auth.login(email, password) : await auth.signup(email, password, name)), '로그인하지 못했어요');
  const social = (p: SocialProvider) => run(async () => done(await auth.social(p, await providerToken(p))), '로그인하지 못했어요');

  const ready = email.includes('@') && password.length >= (mode === 'signup' ? 8 : 1);

  if (forgot) return <ForgotPassword initialEmail={email} onCancel={() => setForgot(false)} onDone={done} />;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 72, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={[s.big, { fontSize: 32 }]}>Travel One</Text>
          <Sub>여행 경비를 자동으로 모으고, 예산과 일정을 같이 맞춰요.</Sub>
        </View>
        {SOCIAL_ENABLED ? <Card>
          <SocialButtons onPick={social} disabled={busy} />
          {SOCIAL_MOCK ? <Sub style={{ marginTop: 8 }}>테스트용 로그인이에요. 실제 카카오·Apple·Google 계정 연결은 출시 전에 붙여요. 이 기기에서는 같은 테스트 계정으로 들어가요.</Sub> : null}
        </Card> : null}
        <Card>
          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: 'login', label: '이메일 로그인' },
              { value: 'signup', label: '이메일 가입' },
            ]}
          />
          <View style={{ gap: 10, marginTop: 14 }}>
            {mode === 'signup' ? <Field label="이름 (동행자에게 보여요)" value={name} onChangeText={setName} testID="login-name" /> : null}
            <Field label="이메일" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" testID="login-email" />
            <Field
              label={mode === 'signup' ? '비밀번호 (8자 이상)' : '비밀번호'}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              textContentType={mode === 'signup' ? 'newPassword' : 'password'}
              onSubmitEditing={() => ready && submit()}
              testID="login-password"
            />
            {error ? (
              <Text style={[s.body, { color: C.spent }]} testID="login-error">
                {error}
              </Text>
            ) : null}
            <Button title={mode === 'login' ? '로그인' : '가입하고 시작하기'} onPress={submit} disabled={!ready || busy} testID="login-submit" />
            {mode === 'login' ? <Button kind="ghost" small title="비밀번호를 잊었어요" onPress={() => (setError(null), setForgot(true))} testID="login-forgot" /> : null}
          </View>
          <Sub style={{ marginTop: 10 }}>비밀번호는 서버에 해시로만 저장되고, 로그인 상태는 이 휴대폰 보안 저장소에 보관돼요.</Sub>
        </Card>
        <Button kind="ghost" title="로그인 없이 둘러보기" onPress={() => setGuest(true)} testID="login-guest" />
        <Sub style={{ textAlign: 'center' }}>둘러보기 데이터는 이 기기에만 저장돼요.</Sub>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ForgotPassword({ initialEmail, onCancel, onDone }: { initialEmail: string; onCancel: () => void; onDone: (u: Awaited<ReturnType<ReturnType<typeof useApp>['auth']['login']>>) => void }) {
  const { auth } = useApp();
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ text: message(e, '요청을 처리하지 못했어요'), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      await auth.forgotPassword(email);
      setSent(true);
      setMsg({ text: `${email.trim()}(으)로 가입했다면 6자리 코드를 보냈어요. 15분 안에 넣어 주세요.` });
    });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 72, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <Card>
          <H>비밀번호 재설정</H>
          <View style={{ gap: 10, marginTop: 8 }}>
            <Field label="가입한 이메일" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" testID="forgot-email" />
            <Button kind={sent ? 'secondary' : 'primary'} title={sent ? '코드 다시 받기' : '코드 받기'} onPress={send} disabled={busy || !email.includes('@')} testID="forgot-send" />
            {sent ? (
              <>
                <Field label="메일로 받은 6자리 코드" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" testID="forgot-code" />
                <Field label="새 비밀번호 (8자 이상)" value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" testID="forgot-password" />
                <Button title="새 비밀번호로 로그인" disabled={busy || code.length !== 6 || pw.length < 8} onPress={() => run(async () => onDone(await auth.resetPassword(email, code, pw)))} testID="forgot-reset" />
                <Sub>재설정하면 다른 기기에서는 모두 로그아웃돼요.</Sub>
              </>
            ) : null}
            {msg ? (
              <Text style={[s.body, msg.bad ? { color: C.spent } : null]} testID="forgot-msg">
                {msg.text}
              </Text>
            ) : null}
          </View>
        </Card>
        <Button kind="ghost" title="로그인으로 돌아가기" onPress={onCancel} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
