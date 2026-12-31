/** 길찾기 버튼. 해외는 바로 Google 지도, 국내는 누르면 네이버 지도·카카오맵 중에 고른다. */
import React from 'react';
import { View } from 'react-native';
import type { Travel } from '@travel-one/core';
import { inKorea, openGoogle, openKakao, openNaver, type NavPoint } from '../navLinks';
import { Button, Row } from './kit';

export function RouteButton({ from, to, mode = '대중교통', title = '길찾기', kind, small, testID }: { from: NavPoint; to: NavPoint; mode?: Travel['mode']; title?: string; kind?: 'primary' | 'secondary'; small?: boolean; testID?: string }) {
  const [pick, setPick] = React.useState(false);
  const key = `${to.lat},${to.lng}`;
  React.useEffect(() => setPick(false), [key]);
  if (!pick) return <Button title={title} icon="navigate-outline" kind={kind} small={small} testID={testID} onPress={() => (inKorea(to) ? setPick(true) : void openGoogle(from, to, mode))} />;
  return (
    <Row style={{ gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Button title="네이버 지도" kind={kind} small={small} testID={testID ? `${testID}-naver` : undefined} onPress={() => void openNaver(from, to, mode)} />
      </View>
      <View style={{ flex: 1 }}>
        <Button title="카카오맵" kind={kind} small={small} testID={testID ? `${testID}-kakao` : undefined} onPress={() => void openKakao(from, to, mode)} />
      </View>
    </Row>
  );
}
