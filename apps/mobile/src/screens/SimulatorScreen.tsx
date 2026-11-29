/** 결제 시뮬레이터: 실제 금융 데이터 없이 같은 엔진으로 시나리오 검증 */
import React from 'react';
import { View } from 'react-native';
import { useApp } from '../store';
import { SIM_EVENTS } from '../simulator';
import { Button, Card, H, Screen, Segmented, Sub, Toggle } from '../ui/kit';

export function SimulatorScreen() {
  const { ledger: l, fireSim, reset, offline, setOffline, refresh } = useApp();
  const groups = [...new Set(SIM_EVENTS.map((e) => e.group))];
  const days = Array.from({ length: l.trip.days }, (_, i) => String(i));
  return (
    <Screen>
      <Sub>누르면 실제 앱이 받는 것과 같은 신호(카드 알림·문자·영수증 등)를 만들어 엔진에 넣어요. 결과는 아래쪽 알림과 각 화면에 바로 보여요.</Sub>
      <Card>
        <H>여행 날짜</H>
        <Segmented<string>
          value={String(l.today)}
          onChange={(v) => {
            l.todayOverride = Number(v);
            refresh();
          }}
          options={days.map((d) => ({ value: d, label: `${Number(d) + 1}일차` }))}
        />
        <View style={{ height: 8 }} />
        <Toggle label="오프라인" hint="연결이 끊겨도 기기에 먼저 기록하고, 마지막 동기화 시각을 보여줘요" value={offline} onChange={setOffline} />
      </Card>
      {groups.map((g) => (
        <Card key={g}>
          <H>{g}</H>
          <View style={{ gap: 8 }}>
            {SIM_EVENTS.filter((e) => e.group === g).map((e) => (
              <Button key={e.id} kind="secondary" title={e.label} onPress={() => fireSim(e.id)} testID={`sim-${e.id}`} />
            ))}
          </View>
        </Card>
      ))}
      <Button kind="ghost" title="처음 상태로 되돌리기" onPress={reset} />
    </Screen>
  );
}
