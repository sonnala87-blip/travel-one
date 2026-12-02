import React, { useEffect } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { NavigationContainer, DefaultTheme, createNavigationContainerRef } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from './store';
import { RootNavigator, type RootStack } from './navigation';
import { LoginScreen } from './screens/LoginScreen';
import { installSystemBack } from './backNav';
import { MemoryProvider } from './memories';
import { CoachProvider } from './ui/Coach';

const navRef = createNavigationContainerRef<RootStack>();
import { C } from './ui/theme';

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
      <View accessibilityRole="alert" testID="toast" style={{ backgroundColor: C.ink, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 520, width: '100%' }}>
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
  // 안드로이드 뒤로 버튼·브라우저 뒤로 가기 → 앱 안에서 이전 화면으로
  useEffect(() => installSystemBack(() => (navRef.isReady() ? (navRef as never) : null)), []);
  if (!hydrated || !authChecked)
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator />
      </View>
    );
  if (!user && !guest) return <LoginScreen />;
  return (
    // 첫 여행을 만들면 화면 묶음이 통째로 바뀌므로 내비게이션 상태도 새로 시작한다
    <NavigationContainer key={hasTrips ? 'app' : 'welcome'} ref={navRef} theme={theme}>
      <RootNavigator />
    </NavigationContainer>
  );
}

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, primary: C.ink } };

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <MemoryProvider>
          <CoachProvider>
            <Gate />
          </CoachProvider>
        </MemoryProvider>
        <ToastView />
        <StatusBar style="dark" />
      </AppProvider>
    </SafeAreaProvider>
  );
}
