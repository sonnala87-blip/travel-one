/**
 * 화면 구조 C 'AI 동행'의 첫 화면: 여행 비서.
 * - 오늘 할 일과 지금 상황에 맞는 제안 카드 (예산 초과 예상 → 재설계, 절약 중 → 업그레이드, 확인할 결제, 정산).
 * - 아래 '무엇이든 물어보세요': 지금은 AI 키 없이 말 속 낱말로 알맞은 화면을 찾아 데려간다 (interpretAsk).
 *   AI API 키가 생기면 같은 자리에서 실제 답을 만들도록 바꾼다.
 */
import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { won } from '../format';
import { Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';
import { useHomeCtx, useDayRoute, Widget } from './HomeScreen';
import { RecapPrompt } from './RecapScreen';

export interface AskAnswer {
  text: string;
  to?: string;
  params?: object;
  label?: string;
}

/** 말 속 낱말로 갈 화면 고르기 (AI 키 없이 쓰는 버전). 순서가 곧 우선순위. */
export function interpretAsk(q: string): AskAnswer {
  const t = q.replace(/\s+/g, '');
  const rules: Array<[RegExp, AskAnswer]> = [
    [/(결제|썼|샀|지출|영수증).*(추가|기록|넣)|영수증|직접추가/, { text: '결제를 바로 적을 수 있게 열어 드릴게요. 영수증을 찍으면 금액을 읽어 채워요.', to: 'Add', label: '결제 추가' }],
    [/남은돈|얼마남|예산|돈이|아껴|절약|초과|모자/, { text: '남은 돈과 앞으로 쓸 돈을 보고, 모자라면 일정을 다시 짜 드려요.', to: 'Replan', label: '일정 재설계 보기' }],
    [/맛집|식당|밥|라멘|카페|먹을|근처|관광|가볼|갈만/, { text: '오늘 갈 곳 주변을 일정에서 보여 드릴게요. 장소를 누르면 가는 길과 영업시간이 나와요.', to: 'Plan', label: '일정·지도 보기' }],
    [/길|어떻게가|지하철|버스|이동|교통/, { text: '오늘 동선과 가는 길을 일정 지도에서 보여 드릴게요.', to: 'Plan', label: '오늘 동선 보기' }],
    [/정산|나눠|누가|보내|친구|동행/, { text: '동행자와 주고받을 돈을 계산해 뒀어요.', to: 'Settlement', label: '정산 보기' }],
    [/항공|비행기|호텔|숙소|코스|계획|새여행|다음여행/, { text: '항공 → 호텔 → 코스 순서로 같이 짜 볼게요. 이미 산 건 건너뛸 수 있어요.', to: 'AutoPlan', params: { fromTrip: true }, label: '여행 계획하기' }],
    [/확인|이상한|중복|틀린/, { text: '확인이 필요한 결제를 모아 뒀어요.', to: 'Review', label: '확인 필요 함' }],
    [/날씨|비와|우산|추워|더워/, { text: '여행지 날씨는 오늘 화면 날씨 카드에 있어요. 출발 16일 전부터는 실제 예보가 나와요.' }],
    [/보고서|내보내|엑셀|pdf|csv/i, { text: '여행 경비 보고서를 만들어 드릴게요.', to: 'Report', label: '보고서 보기' }],
  ];
  for (const [re, a] of rules) if (re.test(t)) return a;
  return { text: '아직은 정해진 질문만 알아들어요. 아래 예시처럼 물어봐 주세요.' };
}

const EXAMPLES = ['남은 돈으로 뭐 할까?', '근처 맛집', '결제 추가', '정산 얼마야?'];

export function AssistHomeScreen() {
  const app = useApp();
  const { ledger: l, forecast: f, user } = app;
  const ctx = useHomeCtx();
  const route = useDayRoute(ctx);
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [chat, setChat] = useState<Array<{ q: string; a: AskAnswer }>>([]);
  const sum = l.summary();
  const next = l.timeline().find((i) => i.day >= ctx.fromDay && !i.isPaid);
  const name = user?.name ? `${user.name}님, ` : '';
  const head = ctx.ph.phase === 'before' ? `떠나기 ${ctx.ph.daysUntil}일 전이에요` : ctx.ph.phase === 'after' ? '여행은 어떠셨어요?' : next ? `다음은 ${next.title}` : '오늘 일정은 끝났어요';

  const tips: Array<{ title: string; text: string; to: string; params?: object; cta: string }> = [];
  if (f.state === 'over') tips.push({ title: '예산이 넘칠 것 같아요', text: `지금 속도면 ${won(-f.variance)} 넘쳐요. 싼 식당·대중교통으로 바꾼 일정을 보여 드릴까요?`, to: 'Replan', cta: '대체 일정 보기' });
  if (f.state === 'saving') tips.push({ title: '돈이 남을 것 같아요', text: `예상보다 ${won(f.variance)} 남아요. 맛집이나 체험으로 일정을 올려 볼까요?`, to: 'Replan', cta: '업그레이드 보기' });
  if (sum.needsReviewCount) tips.push({ title: `확인할 결제 ${sum.needsReviewCount}건`, text: '같은 결제인지, 여행 결제가 맞는지 한 번만 봐 주세요.', to: 'Review', cta: '확인하기' });
  if (!route.list.length && ctx.ph.phase !== 'after') tips.push({ title: '오늘 일정이 비어 있어요', text: '도시에 맞는 코스를 짜 드릴까요?', to: 'AutoPlan', params: { fromTrip: true }, cta: '코스 받기' });

  const ask = (text: string) => {
    const v = text.trim();
    if (!v) return;
    setChat((c) => [...c.slice(-2), { q: v, a: interpretAsk(v) }]);
    setQ('');
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <Screen>
        <Sub>
          {l.trip.name} · {ctx.ph.phase === 'during' ? `${l.today + 1}일차` : ctx.ph.phase === 'before' ? `D-${ctx.ph.daysUntil}` : '여행 끝'}
        </Sub>
        <Text style={[s.body, { fontSize: Math.round(26 * C.font), fontWeight: '900', color: C.ink, lineHeight: Math.round(32 * C.font) }]} testID="assist-head">
          {name}
          {head}
        </Text>
        <RecapPrompt />
        <Widget id="next" ctx={ctx} half={false} />
        {tips.map((t) => (
          <Card key={t.title} tone={1} testID="assist-tip">
            <Text style={[s.body, { fontWeight: '800' }]}>{t.title}</Text>
            <Sub style={{ marginVertical: 4 }}>{t.text}</Sub>
            <View style={{ flexDirection: 'row' }}>
              <Button small title={t.cta} onPress={() => ctx.go(t.to, t.params)} />
            </View>
          </Card>
        ))}
        <Card testID="assist-ask">
          <H>무엇이든 물어보세요</H>
          {chat.map((c, i) => (
            <View key={i} style={{ gap: 6, marginTop: 8 }}>
              <Text style={[s.body, { alignSelf: 'flex-end', backgroundColor: C.sel, color: C.onSel, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, overflow: 'hidden', maxWidth: '85%' }]}>{c.q}</Text>
              <View style={{ alignSelf: 'flex-start', backgroundColor: C.soft, padding: 10, borderRadius: 16, maxWidth: '90%', gap: 6 }}>
                <Text style={s.body}>{c.a.text}</Text>
                {c.a.to ? <Button small kind="secondary" title={c.a.label ?? '열기'} onPress={() => ctx.go(c.a.to!, c.a.params)} /> : null}
              </View>
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' }}>
            <TextInput
              value={q}
              onChangeText={setQ}
              onSubmitEditing={() => ask(q)}
              placeholder="예: 남은 돈으로 뭐 할까?"
              placeholderTextColor={C.mute}
              returnKeyType="send"
              testID="assist-input"
              style={[s.input, { flex: 1, minWidth: 0, minHeight: 44, fontSize: 16 }]}
            />
            <Button small title="보내기" onPress={() => ask(q)} testID="assist-send" />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {EXAMPLES.map((e) => (
              <Pressable key={e} onPress={() => ask(e)} style={{ backgroundColor: C.soft, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, minHeight: 32, justifyContent: 'center' }} accessibilityRole="button">
                <Text style={s.sub}>{e}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
        <Row>
          <View style={{ flex: 1 }}>
            <Widget id="todaySpent" ctx={ctx} half />
          </View>
          <View style={{ width: 12 }} />
          <View style={{ flex: 1 }}>
            <Widget id="weather" ctx={ctx} half />
          </View>
        </Row>
        <Widget id="timeline" ctx={ctx} half={false} />
        <Button kind="secondary" title="일정 전체 보기" onPress={() => ctx.go('Plan')} testID="assist-plan" />
      </Screen>
    </View>
  );
}
