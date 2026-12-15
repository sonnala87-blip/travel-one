/**
 * 지갑 탭 (화면 구조 A·B·C): 예산 · 내역 · 현금·교통카드(또는 정산)를 위 칸으로 바꿔 본다.
 * 숨긴 탭(Transactions·Settlement)으로 가면 해당 칸이 열린 채로 이 화면이 뜬다.
 */
import React, { useState } from 'react';
import { View } from 'react-native';
import { useRoute } from '@react-navigation/native';
import { DashboardScreen } from './DashboardScreen';
import { TransactionsScreen } from './TransactionsScreen';
import { WalletScreen } from './WalletScreen';
import { SettlementScreen } from './SettlementScreen';
import { Segmented } from '../ui/kit';
import { C } from '../ui/theme';
import { useStyle } from '../style/StyleProvider';
import { walletSegs, type WalletSeg } from '../style/layouts';

const startOf = (route: string): WalletSeg => (route === 'Transactions' ? 'list' : route === 'Settlement' ? 'settle' : 'budget');

export function WalletTabScreen() {
  const route = useRoute();
  const { structure } = useStyle();
  const segs = walletSegs(structure.id);
  const [seg, setSeg] = useState<WalletSeg>(startOf(route.name));
  const cur = segs.some((x) => x.value === seg) ? seg : 'budget';
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 10 }} testID="wallet-seg">
        <Segmented options={segs} value={cur} onChange={setSeg} />
      </View>
      <View style={{ flex: 1 }}>
        {cur === 'budget' ? <DashboardScreen /> : cur === 'list' ? <TransactionsScreen /> : cur === 'cash' ? <WalletScreen /> : <SettlementScreen />}
      </View>
    </View>
  );
}
