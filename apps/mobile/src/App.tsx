import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { NavigationContainer, DefaultTheme, createNavigationContainerRef } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from './store';
import { RootNavigator, type RootStack } from './navigation';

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

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, primary: C.ink } };

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <NavigationContainer ref={navRef} theme={theme}>
          <RootNavigator />
        </NavigationContainer>
        <ToastView />
        <StatusBar style="dark" />
      </AppProvider>
    </SafeAreaProvider>
  );
}
