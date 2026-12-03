import React from 'react';
import { Pressable, Text, View } from 'react-native';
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
import { TripsScreen } from './screens/TripsScreen';
import { LandingScreen } from './screens/LandingScreen';
import { MyTripsScreen } from './screens/MyTripsScreen';
import { PastTripScreen } from './screens/PastTripScreen';
import { GalleryScreen } from './screens/GalleryScreen';
import { CoachScreen, CoachSpot, HelpButton } from './ui/Coach';
import { ItineraryScreen } from './screens/ItineraryScreen';
import { AutoPlanScreen } from './screens/AutoPlanScreen';
import { useApp } from './store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStyle } from './style/StyleProvider';
import { StyleScreen } from './screens/StyleScreen';
import { MenuButton } from './ui/MenuButton';
import { RecapScreen } from './screens/RecapScreen';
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
  /** 여행 계획하기 (항공 → 호텔 → 코스). fromTrip: 지금 여행의 일정을 바꾼다. 없으면 새 여행. */
  AutoPlan: { fromTrip?: boolean } | undefined;
  /** 지금 여행 한눈에 (예전 홈). */
  TripHome: undefined;
  /** 내 일정 관리: 다가오는 일정 | 지나간 추억. */
  MyTrips: { seg?: 'upcoming' | 'past' } | undefined;
  /** 지나간 여행 하나 (기록·Memory). */
  PastTrip: { id: string };
  /** 내 갤러리. */
  Gallery: undefined;
  /** 화면 스타일 (기본 스타일·나만의 프리셋·다크 모드). */
  Style: undefined;
  /** 여행 돌아보기 (다녀온 여행 체크리스트·후기). */
  Recap: { id: string };
  /** 더보기 (탭에서 빼고 화면 오른쪽 위 내 메뉴 버튼으로 연다). */
  More: undefined;
};

export type Nav = NativeStackNavigationProp<RootStack>;

const Stack = createNativeStackNavigator<RootStack>();
const Tab = createBottomTabNavigator();

type IconName = React.ComponentProps<typeof Ionicons>['name'];
/** 탭 아이콘: 한 세트 선 아이콘 (고른 탭은 채운 아이콘). */
const icon = (name: string) =>
  function TabIcon({ focused, color, size }: { focused: boolean; color: string; size: number }) {
    return <Ionicons name={(focused ? name : `${name}-outline`) as IconName} size={size ?? 22} color={color} />;
  };

function HeaderLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ paddingLeft: 12 }} accessibilityRole="button" testID={testID}>
      <Text style={{ color: C.accent, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

/** 화면 위 '‹ 뒤로' 버튼 (모든 화면에 같은 모양으로 잘 보이게). */
export function BackPill({ onPress, scope }: { onPress: () => void; scope?: string }) {
  return (
    <CoachSpot id="back" scope={scope}>
      <Pressable
        onPress={onPress}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="뒤로"
        testID="header-back"
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', marginLeft: 8, marginRight: 8, paddingLeft: 8, paddingRight: 12, height: 34, borderRadius: 17, backgroundColor: pressed ? C.line : C.soft, borderWidth: 1, borderColor: C.line })}
      >
        <Text style={{ fontSize: 22, lineHeight: 24, color: C.ink, fontWeight: '700', marginTop: -2 }}>‹</Text>
        <Text style={{ fontSize: 15, color: C.ink, fontWeight: '800', marginLeft: 4 }}>뒤로</Text>
      </Pressable>
    </CoachSpot>
  );
}

const withHelp = (scope: string, right?: React.ReactNode, menu?: boolean) =>
  function HeaderRight() {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {right}
        <HelpButton scope={scope} />
        {menu ? <MenuButton scope={scope} /> : null}
      </View>
    );
  };


/** 화면마다 사용법을 붙인다 (처음 들어가면 한 번, 그 뒤로는 ? 버튼). */
const coachLayout = ({ children, route, navigation }: { children: React.ReactElement; route: { name: string; key: string }; navigation: unknown }) => (
  <CoachScreen name={route.name} scope={route.key} navigation={navigation as never}>
    {children}
  </CoachScreen>
);

function Tabs() {
  const { ledger } = useApp();
  const { preset } = useStyle();
  const insets = useSafeAreaInsets();
  const review = ledger.summary().needsReviewCount;
  const pill = preset.tab === 'pill';
  return (
    <Tab.Navigator
      backBehavior="history"
      initialRouteName={preset.startScreen}
      screenLayout={coachLayout as never}
      screenOptions={({ navigation, route }) => ({
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.mute,
        tabBarShowLabel: preset.tabLabels,
        tabBarLabelStyle: { fontWeight: '700', fontSize: 11 },
        tabBarStyle: pill
          ? { marginHorizontal: 14, marginBottom: insets.bottom + 10, height: 64, paddingBottom: 8, paddingTop: 6, borderRadius: 32, borderTopWidth: 0, backgroundColor: C.card, elevation: 10, shadowColor: '#000', shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } }
          : { backgroundColor: C.card, borderTopColor: C.line },
        sceneStyle: { backgroundColor: C.bg },
        headerStyle: { backgroundColor: C.card },
        headerTintColor: C.ink,
        headerTitleStyle: { fontWeight: '800' },
        headerTitleAlign: 'center',
        // 홈이 아닌 탭에는 뒤로 버튼 (이전에 보던 탭 → 홈)
        headerLeft: () => <BackPill scope={route.key} onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))} />,
        headerRight: withHelp(route.key, undefined, true),
      })}
    >
      <Tab.Screen name="Home" component={LandingScreen} options={{ title: '홈', tabBarLabel: '홈', tabBarIcon: icon('home'), headerShown: false }} />
      <Tab.Screen name="Plan" component={ItineraryScreen} options={{ title: '일정', tabBarLabel: '일정', tabBarIcon: icon('calendar') }} />
      <Tab.Screen
        name="Money"
        component={DashboardScreen}
        options={({ navigation, route }) => ({
          title: '예산',
          tabBarLabel: '예산',
          tabBarIcon: icon('wallet'),
          headerRight: withHelp(route.key, <HeaderLink label="+ 결제" onPress={() => navigation.navigate('Add')} testID="header-add" />, true),
        })}
      />
      <Tab.Screen
        name="Transactions"
        component={TransactionsScreen}
        options={({ navigation, route }) => ({
          title: '결제 내역',
          tabBarLabel: '내역',
          tabBarIcon: icon('receipt'),
          tabBarBadge: review || undefined,
          headerRight: withHelp(route.key, <HeaderLink label="+ 추가" onPress={() => navigation.navigate('Add')} testID="header-add-tx" />, true),
        })}
      />
      <Tab.Screen name="Settlement" component={SettlementScreen} options={{ title: '동행·정산', tabBarLabel: '정산', tabBarIcon: icon('people') }} />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { hasTrips } = useApp();
  const opts = ({ navigation, route }: { navigation: { goBack: () => void }; route: { key: string } }) => ({
    headerTitleStyle: { fontWeight: '800' as const },
    headerTitleAlign: 'center' as const,
    contentStyle: { backgroundColor: C.bg },
    headerStyle: { backgroundColor: C.card },
    headerTintColor: C.ink,
    // 기본 화살표 대신 눈에 잘 띄는 '‹ 뒤로' (안드로이드·iOS·웹 같은 모양)
    headerBackVisible: false,
    headerLeft: ({ canGoBack }: { canGoBack?: boolean }) => (canGoBack ? <BackPill scope={route.key} onPress={() => navigation.goBack()} /> : null),
    headerRight: withHelp(route.key),
  });
  // 여행이 하나도 없으면 첫 화면과 여행 만들기만
  if (!hasTrips)
    return (
      <Stack.Navigator key="welcome" screenOptions={opts} screenLayout={coachLayout as never}>
        <Stack.Screen name="Welcome" component={LandingScreen} options={{ title: 'Travel One', headerShown: false }} />
        <Stack.Screen name="TripSetup" component={TripSetupScreen} options={{ title: '새 여행' }} />
        <Stack.Screen name="AutoPlan" component={AutoPlanScreen} options={{ title: '여행 계획하기' }} />
        <Stack.Screen name="MyTrips" component={MyTripsScreen} options={{ title: '내 일정 관리' }} />
        <Stack.Screen name="PastTrip" component={PastTripScreen} options={{ title: '지나간 추억' }} />
        <Stack.Screen name="Gallery" component={GalleryScreen} options={{ title: '내 갤러리' }} />
        <Stack.Screen name="Trips" component={TripsScreen} options={{ title: '내 여행' }} />
        <Stack.Screen name="Style" component={StyleScreen} options={{ title: '화면 스타일' }} />
        <Stack.Screen name="Recap" component={RecapScreen} options={{ title: '여행 돌아보기' }} />
      </Stack.Navigator>
    );
  return (
    <Stack.Navigator key="app" screenOptions={opts} screenLayout={coachLayout as never}>
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="TripHome" component={HomeScreen} options={{ title: '지금 여행' }} />
      <Stack.Screen name="MyTrips" component={MyTripsScreen} options={{ title: '내 일정 관리' }} />
      <Stack.Screen name="PastTrip" component={PastTripScreen} options={{ title: '지나간 추억' }} />
      <Stack.Screen name="Gallery" component={GalleryScreen} options={{ title: '내 갤러리' }} />
      <Stack.Screen name="Trips" component={TripsScreen} options={{ title: '내 여행' }} />
      <Stack.Screen name="TripSetup" component={TripSetupScreen} options={({ route }) => ({ title: route.params?.edit ? '여행 정보' : '새 여행' })} />
      <Stack.Screen name="AutoPlan" component={AutoPlanScreen} options={{ title: '여행 계획하기' }} />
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
      <Stack.Screen name="Style" component={StyleScreen} options={{ title: '화면 스타일' }} />
      <Stack.Screen name="Recap" component={RecapScreen} options={{ title: '여행 돌아보기' }} />
      <Stack.Screen name="More" component={MoreScreen} options={{ title: '내 메뉴' }} />
    </Stack.Navigator>
  );
}
