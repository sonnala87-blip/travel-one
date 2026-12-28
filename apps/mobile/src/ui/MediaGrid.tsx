/** 추억 사진·동영상: 바둑판 목록과 크게 보기. */
import React, { useCallback, useState } from 'react';
import { Image, Modal, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useBackHandler } from '../backNav';
import type { MemoryMedia } from '../memories';

export interface ShownMedia {
  media: MemoryMedia;
  uri: string | null;
}

export function MediaTile({ item, size, onPress, testID }: { item: ShownMedia; size: number; onPress?: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={item.media.kind === 'video' ? '동영상 보기' : '사진 보기'} testID={testID} style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', backgroundColor: '#1d2733' }}>
      {item.uri && item.media.kind === 'image' ? <Image source={{ uri: item.uri }} style={{ width: size, height: size }} resizeMode="cover" /> : null}
      {item.media.kind === 'video' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 16, marginLeft: 3 }}>▶</Text>
          </View>
          <Text style={{ color: '#fff', fontSize: 11, marginTop: 6 }}>동영상</Text>
        </View>
      ) : null}
      {!item.uri ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 4, backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <Text style={{ color: '#fff', fontSize: 10 }}>이 기기에 없음</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** 바둑판 (한 줄 3개). */
export function MediaGrid({ items, onOpen, testID }: { items: ShownMedia[]; onOpen: (i: number) => void; testID?: string }) {
  const { width } = useWindowDimensions();
  const size = Math.floor((Math.min(width, 560) - 32 - 32 - 12) / 3);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} testID={testID}>
      {items.map((m, i) => (
        <MediaTile key={m.media.id} item={m} size={size} onPress={() => onOpen(i)} testID={`${testID ?? 'media'}-${i}`} />
      ))}
    </View>
  );
}

function VideoBig({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.play();
  });
  return <VideoView player={player} style={{ width: '100%', height: '100%' }} contentFit="contain" nativeControls />;
}

/** 크게 보기 (이전·다음). */
export function MediaViewer({ items, index, onClose }: { items: ShownMedia[]; index: number | null; onClose: () => void }) {
  const [i, setI] = useState(index ?? 0);
  const open = index !== null;
  React.useEffect(() => {
    if (index !== null) setI(index);
  }, [index]);
  const close = useCallback(() => onClose(), [onClose]);
  useBackHandler(open, close);
  if (!open) return null;
  const cur = items[i];
  return (
    <Modal visible animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000' }} testID="media-viewer">
        <View style={{ flex: 1 }}>
          {cur?.uri ? cur.media.kind === 'video' ? <VideoBig key={cur.media.id} uri={cur.uri} /> : <Image source={{ uri: cur.uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : <Text style={{ color: '#fff', textAlign: 'center', marginTop: 120 }}>이 기기에 파일이 없어요</Text>}
        </View>
        <View style={{ position: 'absolute', top: 40, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable onPress={close} hitSlop={10} accessibilityRole="button" testID="media-close" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.2)' }}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>‹ 뒤로</Text>
          </Pressable>
          <Text style={{ color: '#fff' }}>
            {i + 1} / {items.length}
          </Text>
        </View>
        {items.length > 1 ? (
          <View style={{ position: 'absolute', bottom: 40, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
            <Pressable disabled={i === 0} onPress={() => setI(i - 1)} accessibilityRole="button" style={{ opacity: i === 0 ? 0.3 : 1, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.2)' }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>이전</Text>
            </Pressable>
            <Pressable disabled={i === items.length - 1} onPress={() => setI(i + 1)} accessibilityRole="button" style={{ opacity: i === items.length - 1 ? 0.3 : 1, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.2)' }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>다음</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
