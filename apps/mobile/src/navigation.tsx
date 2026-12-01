import React from 'react';
import { Pressable, Text } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { DashboardScreen } from './screens/DashboardScreen';
import { HomeScreen } from './screens/HomeScreen';
import { TransactionsScreen } from './screens/TransactionsScreen';
import { AddExpenseScreen } from './screens/AddExpenseScreen';
import { SettlementScreen } from './screens/SettlementScreen';
import { MoreScreen } from './screens/MoreScreen';
import { TxDetailScreen } from './screens/TxDetailScreen';
import { ReplanScreen } from './screens/ReplanScreen';
import { ReviewScreen } from './screens/ReviewScreen';
import { WalletScreen } from './screens/WalletScreen';
import { BudgetScreen } from './screens/BudgetScreen';
import { ReportScreen } from './screens/ReportScreen';
import { PrivacyScreen } from './screens/PrivacyScreen';
import { ConnectionsScreen } from './screens/ConnectionsScreen';
import { SimulatorScreen } from './screens/SimulatorScreen';
import { AccountScreen } from './screens/AccountScreen';
import { CardAlertsScreen } from './screens/CardAlertsScreen';
import { StatementImportScreen } from './screens/StatementImportScreen';
import { BookingInboxScreen } from './screens/BookingInboxScreen';
import { TripSetupScreen } from './screens/TripSetupScreen';
import { TripsScreen, WelcomeScreen } from './screens/TripsScreen';
import { ItineraryScreen } from './screens/ItineraryScreen';
import { AutoPlanScreen } from './screens/AutoPlanScreen';
import { useApp } from './store';
import { C } from './ui/theme';

export type RootStack = {
  Tabs: undefined;
  TxDetail: { id: string };
  Replan: undefined;
  Review: undefined;
  Wallet: undefined;
  Budget: undefined;
  Report: undefined;
  Privacy: undefined;
  Connections: undefined;
  Simulator: undefined;
  Account: undefined;
  CardAlerts: undefined;
  StatementImport: undefined;
  BookingInbox: undefined;
  Welcome: undefined;
  Trips: undefined;
  /** edit: 지금 여행 고치기. 없으면 새 여행 만들기. */
  TripSetup: { edit?: boolean } | undefined;
  /** 결제 직접 추가 */
  Add: undefined;
  /** 앱이 여행 짜 주기 (항공 → 호텔 → 코스). fromTrip: 지금 여행의 일정을 바꾼다. 없으면 새 여행. */
  AutoPlan: { fromTrip?: boolean } | undefined;
};

export type Nav = NativeStackNavigationProp<RootStack>;

const Stack = createNativeStackNavigator<RootStack>();
const Tab = createBottomTabNavigator();

const icon = (e: string) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{e}</Text>;
  };

function HeaderLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ paddingHorizontal: 16 }} accessibilityRole="button" testID={testID}>
      <Text style={{ color: C.accent, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

/** 탭 화면의 뒤로 버튼: 이전에 보던 탭으로, 없으면 홈으로. */
function TabBack({ navigation }: { navigation: { canGoBack: () => boolean; goBack: () => void; navigate: (n: string) => void } }) {
  return (
    <Pressable onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))} hitSlop={10} style={{ paddingHorizontal: 14 }} accessibilityRole="button" accessibilityLabel="뒤로" testID="tab-back">
      <Text style={{ fontSize: 22, color: C.ink }}>←</Text>
    </Pressable>
  );
}

function Tabs() {
  const { ledger } = useApp();
  const review = ledger.summary().needsReviewCount;
  return (
    <Tab.Navigator
      backBehavior="history"
      screenOptions={({ navigation, route }) => ({
        tabBarActiveTintColor: C.ink,
        tabBarInactiveTintColor: C.mute,
        headerTitleStyle: { fontWeight: '800' },
        // 홈이 아닌 탭에는 뒤로 버튼 (이전에 보던 탭 → 홈)
        ...(route.name !== 'Home' ? { headerLeft: () => <TabBack navigation={navigation} /> } : {}),
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={({ navigation }) => ({
          title: 'Travel One',
          tabBarLabel: '홈',
          tabBarIcon: icon('🏠'),
          headerRight: () => (
            <Pressable onPress={() => navigation.navigate('Trips')} hitSlop={8} style={{ paddingHorizontal: 16 }} accessibilityRole="button" testID="header-trips">
              <Text style={{ color: C.accent, fontWeight: '700' }}>내 여행</Text>
            </Pressable>
          ),
        })}
      />
      <Tab.Screen name="Plan" component={ItineraryScreen} options={{ title: '일정', tabBarLabel: '일정', tabBarIcon: icon('📅') }} />
      <Tab.Screen
        name="Money"
        component={DashboardScreen}
        options={({ navigation }) => ({
          title: '예산',
          tabBarLabel: '예산',
          tabBarIcon: icon('💰'),
          headerRight: () => <HeaderLink label="+ 결제 추가" onPress={() => navigation.navigate('Add')} testID="header-add" />,
        })}
      />
      <Tab.Screen
        name="Transactions"
        component={TransactionsScreen}
        options={({ navigation }) => ({
          title: '결제 내역',
          tabBarLabel: '내역',
          tabBarIcon: icon('🧾'),
          tabBarBadge: review || undefined,
          headerRight: () => <HeaderLink label="+ 추가" onPress={() => navigation.navigate('Add')} testID="header-add-tx" />,
        })}
      />
      <Tab.Screen name="Settlement" component={SettlementScreen} options={{ title: '동행·정산', tabBarLabel: '정산', tabBarIcon: icon('👥') }} />
      <Tab.Screen name="More" component={MoreScreen} options={{ title: '더보기', tabBarLabel: '더보기', tabBarIcon: icon('☰') }} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { hasTrips } = useApp();
  const opts = { headerBackTitle: '뒤로', headerTitleStyle: { fontWeight: '800' as const }, contentStyle: { backgroundColor: C.bg } };
  // 여행이 하나도 없으면 첫 화면과 여행 만들기만
  if (!hasTrips)
    return (
      <Stack.Navigator key="welcome" screenOptions={opts}>
        <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ title: 'Travel One' }} />
        <Stack.Screen name="TripSetup" component={TripSetupScreen} options={{ title: '새 여행' }} />
        <Stack.Screen name="AutoPlan" component={AutoPlanScreen} options={{ title: '앱이 여행 짜 주기' }} />
      </Stack.Navigator>
    );
  return (
    <Stack.Navigator key="app" screenOptions={opts}>
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="Trips" component={TripsScreen} options={{ title: '내 여행' }} />
      <Stack.Screen name="TripSetup" component={TripSetupScreen} options={({ route }) => ({ title: route.params?.edit ? '여행 정보' : '새 여행' })} />
      <Stack.Screen name="AutoPlan" component={AutoPlanScreen} options={{ title: '앱이 여행 짜 주기' }} />
      <Stack.Screen name="Add" component={AddExpenseScreen} options={{ title: '결제 직접 추가' }} />
      <Stack.Screen name="TxDetail" component={TxDetailScreen} options={{ title: '결제 상세' }} />
      <Stack.Screen name="Replan" component={ReplanScreen} options={{ title: '일정 재설계' }} />
      <Stack.Screen name="Review" component={ReviewScreen} options={{ title: '확인 필요' }} />
      <Stack.Screen name="Wallet" component={WalletScreen} options={{ title: '지갑' }} />
      <Stack.Screen name="Budget" component={BudgetScreen} options={{ title: '예산 설정' }} />
      <Stack.Screen name="Report" component={ReportScreen} options={{ title: '보고서' }} />
      <Stack.Screen name="Privacy" component={PrivacyScreen} options={{ title: '데이터·권한' }} />
      <Stack.Screen name="Connections" component={ConnectionsScreen} options={{ title: '계정 연결' }} />
      <Stack.Screen name="Simulator" component={SimulatorScreen} options={{ title: '결제 시뮬레이터' }} />
      <Stack.Screen name="Account" component={AccountScreen} options={{ title: '내 계정' }} />
      <Stack.Screen name="CardAlerts" component={CardAlertsScreen} options={{ title: '카드 결제 알림' }} />
      <Stack.Screen name="StatementImport" component={StatementImportScreen} options={{ title: '명세서 올리기' }} />
      <Stack.Screen name="BookingInbox" component={BookingInboxScreen} options={{ title: '예약 메일 전달' }} />
    </Stack.Navigator>
  );
}
