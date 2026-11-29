/** 로그인·가입 (이메일). 소셜 로그인(카카오·애플·구글)은 다음 단계에 이 화면에 붙인다. */
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { ApiError } from '../api';
import { useApp } from '../store';
import { Button, Card, Field, Segmented, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';

type Mode = 'login' | 'signup';

export function LoginScreen() {
  const { auth, setUser, setGuest } = useApp();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const u = mode === 'login' ? await auth.login(email, password) : await auth.signup(email, password, name);
      setPassword('');
      setUser(u);
      setGuest(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '로그인하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const ready = email.includes('@') && password.length >= (mode === 'signup' ? 8 : 1);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 72, gap: 16, maxWidth: 480, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={[s.big, { fontSize: 32 }]}>Travel One</Text>
          <Sub>여행 경비를 자동으로 모으고, 예산과 일정을 같이 맞춰요.</Sub>
        </View>
        <Card>
          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: 'login', label: '로그인' },
              { value: 'signup', label: '가입하기' },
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
            {error ? <Text style={[s.body, { color: C.spent }]} testID="login-error">{error}</Text> : null}
            <Button title={mode === 'login' ? '로그인' : '가입하고 시작하기'} onPress={submit} disabled={!ready || busy} testID="login-submit" />
          </View>
          <Sub style={{ marginTop: 10 }}>비밀번호는 서버에 해시로만 저장되고, 로그인 상태는 이 휴대폰 보안 저장소에 보관돼요.</Sub>
        </Card>
        <Button kind="ghost" title="로그인 없이 둘러보기" onPress={() => setGuest(true)} testID="login-guest" />
        <Sub style={{ textAlign: 'center' }}>둘러보기 데이터는 이 기기에만 저장돼요.</Sub>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
