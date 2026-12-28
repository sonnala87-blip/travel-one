/**
 * 홈: 눈 내리는 삿포로 영상과 따뜻한 배경음 위에 세 가지 선택 버튼.
 * 1. 여행 계획하기 (앱이 항공 → 호텔 → 코스를 짜 줌)  2. 내 일정 관리  3. 내 갤러리
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { tripPhase } from '@travel-one/core';
import { useApp } from '../store';
import { useMemories } from '../memories';
import { CoachSpot, HelpButton } from '../ui/Coach';
import { RecapPrompt } from './RecapScreen';
import { MenuButton } from '../ui/MenuButton';

const VIDEO = require('../../assets/media/sapporo-snow.mp4');
const POSTER = require('../../assets/media/sapporo-poster.jpg');
const MUSIC = require('../../assets/media/warm-piano.mp3');
const SOUND_KEY = 'travel-one/home-sound/v1';
/** 영상 멈춤 기억 ('off'면 멈춘 화면). 휴대폰의 '동작 줄이기'가 켜져 있어도 멈춘다. */
const MOTION_KEY = 'travel-one/home-motion/v1';

type Go = (name: string, params?: object) => void;

function BigChoice({ id, emoji, title, text, onPress }: { id: string; emoji: string; title: string; text: string; onPress: () => void }) {
  return (
    <CoachSpot id={id}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        testID={`home-${id}`}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          paddingVertical: 16,
          paddingHorizontal: 18,
          borderRadius: 18,
          backgroundColor: pressed ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.18)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.45)',
        })}
      >
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 24 }}>{emoji}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 19, textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 6 }}>{title}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.92)', fontSize: 13, marginTop: 2, lineHeight: 18 }}>{text}</Text>
        </View>
        <Text style={{ color: '#fff', fontSize: 24, fontWeight: '300' }}>›</Text>
      </Pressable>
    </CoachSpot>
  );
}

export function LandingScreen() {
  const { trips, addSampleTrip, hasTrips, ledger } = useApp();
  const { records, allMemories } = useMemories();
  const nav = useNavigation();
  const go: Go = (name, params) => (nav.navigate as unknown as Go)(name, params);
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // 배경음은 기본으로 꺼 둔다 (켜면 기억)
  const [sound, setSound] = useState(false);
  const [motion, setMotion] = useState(true);
  const [ready, setReady] = useState(false);
  const unlocked = useRef(Platform.OS !== 'web');

  const player = useVideoPlayer(VIDEO, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  const music = useAudioPlayer(MUSIC);

  useEffect(() => {
    AsyncStorage.getItem(SOUND_KEY)
      .then((v) => v === 'on' && setSound(true))
      .catch(() => {});
    AsyncStorage.getItem(MOTION_KEY)
      .then((v) => v === 'off' && setMotion(false))
      .catch(() => {});
    AccessibilityInfo.isReduceMotionEnabled()
      .then((r) => r && setMotion(false))
      .catch(() => {});
    setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
  }, []);

  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => status === 'readyToPlay' && setReady(true));
    return () => sub.remove();
  }, [player]);

  // 홈이 보일 때만 영상·배경음
  useEffect(() => {
    try {
      music.loop = true;
      music.volume = 0.55;
      if (focused) {
        if (motion) player.play();
        else player.pause();
        if (sound && unlocked.current) music.play();
        else music.pause();
      } else {
        player.pause();
        music.pause();
      }
    } catch {
      /* 재생할 수 없는 기기면 조용히 */
    }
  }, [focused, sound, motion, player, music]);

  // 웹은 처음 누를 때까지 소리를 막는다: 처음 누르면 배경음 시작
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const on = () => {
      if (unlocked.current) return;
      unlocked.current = true;
      if (sound && focused) {
        try {
          music.play();
        } catch {
          /* 무시 */
        }
      }
    };
    document.addEventListener('pointerdown', on, { once: true });
    return () => document.removeEventListener('pointerdown', on);
  }, [music, sound, focused]);

  const toggleMotion = () => {
    const v = !motion;
    setMotion(v);
    AsyncStorage.setItem(MOTION_KEY, v ? 'on' : 'off').catch(() => {});
  };

  const toggleSound = () => {
    const v = !sound;
    unlocked.current = true;
    setSound(v);
    AsyncStorage.setItem(SOUND_KEY, v ? 'on' : 'off').catch(() => {});
  };

  const now = new Date().toISOString();
  const upcoming = trips
    .filter((t) => !t.sample)
    .map((t) => ({ t, p: tripPhase(t, now) }))
    .filter((x) => x.p.phase !== 'after')
    .sort((a, b) => a.t.startDate.localeCompare(b.t.startDate))[0];
  const manageText = upcoming
    ? upcoming.p.phase === 'during'
      ? `지금 ${upcoming.t.name} 여행 중 · ${upcoming.p.day + 1}일차`
      : `다음 여행 D-${upcoming.p.daysUntil} · ${upcoming.t.name}`
    : records.length
      ? `다녀온 여행 ${records.length}개 · 추억 ${allMemories.length}개`
      : '다가오는 일정 D-day, 지나간 추억 기록';
  const mediaCount = allMemories.reduce((a, m) => a + m.media.length, 0);

  return (
    <View style={{ flex: 1, backgroundColor: '#1d2733' }}>
      <Image source={POSTER} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, width: '100%', height: '100%' }} resizeMode="cover" />
      <VideoView player={player} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, opacity: ready || Platform.OS !== 'web' ? 1 : 0 }} contentFit="cover" nativeControls={false} allowsFullscreen={false} allowsPictureInPicture={false} pointerEvents="none" />
      {/* 글씨가 잘 보이게 위·아래를 어둡게 */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,22,34,0.38)' }} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: height * (0.6 - i * 0.1), backgroundColor: 'rgba(15,22,34,0.06)' }} />
      ))}

      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 12, paddingBottom: 20, paddingHorizontal: 18 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' }}>
          <CoachSpot id="sound">
            <Pressable onPress={toggleSound} hitSlop={10} accessibilityRole="button" accessibilityLabel={sound ? '배경음 끄기' : '배경음 켜기'} testID="home-sound" style={{ height: 30, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>{sound ? '🔊 배경음' : '🔇 배경음'}</Text>
            </Pressable>
          </CoachSpot>
          <Pressable onPress={toggleMotion} hitSlop={10} accessibilityRole="button" accessibilityLabel={motion ? '영상 멈추기' : '영상 재생'} testID="home-motion" style={{ height: 30, marginLeft: 6, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>{motion ? '⏸ 영상' : '▶ 영상'}</Text>
          </Pressable>
          <HelpButton light />
          {hasTrips ? <MenuButton light /> : null}
        </View>

        <View style={{ marginTop: height * 0.08, marginBottom: 28 }}>
          <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 14, fontWeight: '700', letterSpacing: 2 }}>SAPPORO · WINTER</Text>
          <Text style={{ color: '#fff', fontSize: 38, fontWeight: '900', marginTop: 4, textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 10 }}>Travel One</Text>
          <Text style={{ color: 'rgba(255,255,255,0.95)', fontSize: 16, marginTop: 6, lineHeight: 22 }}>눈 내리는 거리처럼 포근한 여행,{'\n'}계획부터 추억까지 한 곳에서.</Text>
        </View>

        <View style={{ gap: 12 }}>
          <RecapPrompt glass />
          <BigChoice id="plan" emoji="✈️" title="여행 계획하기" text="예산·날짜·도시·인원만 넣으면 항공 → 호텔 → 코스를 앱이 짜 드려요" onPress={() => go('AutoPlan', {})} />
          <BigChoice id="manage" emoji="🗓️" title="내 일정 관리" text={manageText} onPress={() => go('MyTrips')} />
          <BigChoice id="gallery" emoji="🖼️" title="내 갤러리" text={mediaCount ? `사진·동영상 ${mediaCount}개 · 여행별로 모아 보기` : '여행하며 올린 사진·동영상을 여행별로'} onPress={() => go('Gallery')} />
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 18 }}>
          {hasTrips ? <SmallLink label={`지금 여행: ${ledger.trip.name}`} onPress={() => go('TripHome')} testID="home-current" /> : null}
          <SmallLink label="직접 만들기" onPress={() => go('TripSetup', {})} testID="home-new" />
          <SmallLink label="내 여행·초대 코드" onPress={() => go('Trips')} testID="home-trips" />
          <SmallLink label="화면 스타일" onPress={() => go('Style')} testID="home-style" />
          {!trips.some((t) => t.sample) ? <SmallLink label="예시 여행 열기" onPress={addSampleTrip} testID="home-sample" /> : null}
        </View>

        <View style={{ flex: 1 }} />
        <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, textAlign: 'center', marginTop: 20 }}>
          영상: Snow in Sapporo, Fumikas Sagisavas (CC BY 4.0) · 음악: Heartwarming, Kevin MacLeod (CC BY 3.0)
        </Text>
      </ScrollView>
    </View>
  );
}

function SmallLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" testID={testID} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.3)' }}>
      <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
