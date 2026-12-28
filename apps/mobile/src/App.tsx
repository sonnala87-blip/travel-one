import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, Text, View } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme, createNavigationContainerRef, type NavigationState } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from './store';
import { RootNavigator, type RootStack } from './navigation';
import { LoginScreen } from './screens/LoginScreen';
import { installSystemBack } from './backNav';
import { MemoryProvider } from './memories';
import { CoachProvider } from './ui/Coach';
import { StyleProvider, useStyle } from './style/StyleProvider';
import { StylePickScreen } from './screens/StyleScreen';
import { RecapProvider, onRecapNotification } from './recaps';

const navRef = createNavigationContainerRef<RootStack>();
import { C } from './ui/theme';
import { loadLiveFx } from './fxLive';

// 앱을 열 때 실시간 환율을 받아 둔다 (저장된 값 먼저, 6시간마다 새로)
loadLiveFx();

function ToastView() {
  const { toast, dismissToast } = useApp();
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(dismissToast, 5000);
    return () => clearTimeout(h);
  }, [toast, dismissToast]);
  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: 96, alignItems: 'center' }}>
      <View accessibilityRole="alert" testID="toast" style={{ backgroundColor: C.dark ? '#2c333d' : '#111418', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 520, width: '100%' }}>
        {/* 자동 등록 알림을 누르면 거래 상세(S-04)로 */}
        <Pressable
          style={{ flex: 1 }}
          disabled={!toast.transactionId}
          onPress={() => {
            if (toast.transactionId && navRef.isReady()) navRef.navigate('TxDetail', { id: toast.transactionId });
            dismissToast();
          }}
        >
          <Text style={{ color: '#fff', fontSize: 14, lineHeight: 20 }}>{toast.text}</Text>
        </Pressable>
        {toast.action ? (
          <Pressable
            onPress={() => {
              toast.action!.run();
              dismissToast();
            }}
            hitSlop={8}
          >
            <Text style={{ color: '#7fb0ff', fontWeight: '800' }}>{toast.action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** 저장된 데이터·로그인 확인 → 로그인 화면 또는 앱 */
function Gate() {
  const { hydrated, authChecked, user, guest, hasTrips } = useApp();
  const st = useStyle();
  // 색·모양이 바뀌면 화면 묶음을 새로 그리되, 보던 화면은 그대로 (내비게이션 상태를 넘긴다)
  const navState = React.useRef<NavigationState | undefined>(undefined);
  const navMode = React.useRef('');
  // 안드로이드 뒤로 버튼·브라우저 뒤로 가기 → 앱 안에서 이전 화면으로
  useEffect(() => installSystemBack(() => (navRef.isReady() ? (navRef as never) : null)), []);
  // 돌아보기 알림을 누르면 그 여행 돌아보기로
  useEffect(() => {
    let off = () => {};
    let alive = true;
    onRecapNotification((id) => {
      const open = (n: number) => (navRef.isReady() ? navRef.navigate('Recap', { id }) : n < 20 && setTimeout(() => open(n + 1), 300));
      open(0);
    }).then((f) => (alive ? (off = f) : f()));
    return () => {
      alive = false;
      off();
    };
  }, []);
  if (!hydrated || !authChecked || !st.loaded)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator />
      </View>
    );
  if (!user && !guest) return <LoginScreen />;
  // 처음 한 번: 기본 스타일 3개 중 고르기
  if (!st.picked) return <StylePickScreen />;
  const base = st.dark ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, background: C.bg, card: C.card, text: C.ink, border: C.line, primary: C.accent } };
  const mode = hasTrips ? 'app' : 'welcome';
  return (
    // 첫 여행을 만들면 화면 묶음이 통째로 바뀌므로 내비게이션 상태도 새로 시작한다
    <NavigationContainer
      key={`${mode}-${st.version}`}
      ref={navRef}
      theme={theme}
      initialState={navMode.current === mode ? navState.current : undefined}
      onStateChange={(s) => {
        navState.current = s;
        navMode.current = mode;
      }}
    >
      <RootNavigator />
    </NavigationContainer>
  );
}

/** 앱을 켜면 약 3초: 무채색 배경 가운데 'Travel One' (그 사이 뒤에서 데이터를 불러온다). */
export const SPLASH_MS = 3000;
function Splash() {
  const [on, setOn] = useState(true);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const h = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 300, useNativeDriver: false }).start(() => setOn(false)), SPLASH_MS);
    return () => clearTimeout(h);
  }, [fade]);
  if (!on) return null;
  return (
    <Animated.View testID="splash" accessibilityLabel="Travel One" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#1c1c1e', alignItems: 'center', justifyContent: 'center', opacity: fade, zIndex: 1000 }}>
      <StatusBar style="light" />
      <Text style={{ color: '#ffffff', fontSize: 40, fontWeight: '800', letterSpacing: 1 }}>Travel One</Text>
    </Animated.View>
  );
}

function ThemedStatusBar() {
  const { dark } = useStyle();
  return <StatusBar style={dark ? 'light' : 'dark'} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StyleProvider>
          <MemoryProvider>
            <RecapProvider>
              <CoachProvider>
                <Gate />
              </CoachProvider>
            </RecapProvider>
          </MemoryProvider>
          <ToastView />
          <ThemedStatusBar />
          <Splash />
        </StyleProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
