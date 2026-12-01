/**
 * 이동 상세 안내 (일정 카드 사이 '┆ 대중교통 약 18분' 줄을 누르면 열린다).
 *
 * 어디서 무엇(노선·번호)을 어느 방면으로 타고, 몇 정거장 가서 어디서 내려 어느 쪽으로 나가는지, 요금, 놓쳤을 때 대안 두 개.
 * 로그인해 있고 서버에 경로 API 키가 있으면 실제 경로(Google), 아니면 예시(도쿄·오사카) / 추정 경로. 화면 위에 꼭 출처를 밝힌다.
 */
import React, { useEffect, useState } from "react";
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import {
  directionsUrl,
  planFromTravel,
  type TransitLeg,
  type TransitPlan,
  type TransitRoute,
  type Travel,
} from "@travel-one/core";
import { useApp } from "../store";
import { useBackHandler } from "../backNav";
import { won } from "../format";
import { Button, Card, H, Row, Sub, s } from "./kit";
import { C } from "./theme";

type Pt = { lat: number; lng: number; name: string; emoji?: string };

export interface TransitRequest {
  from: Pt;
  to: Pt;
  travel: Travel;
  city: string;
  /** 1회 대중교통 요금 (원). */
  fare?: number;
  label?: string;
}

/** 서버에 키가 없다고 한 번 들으면 이번 실행 동안은 다시 묻지 않는다. */
let serverOff = false;

function usePlan(req: TransitRequest | null): {
  plan: TransitPlan | null;
  loading: boolean;
} {
  const { auth, user } = useApp();
  const [plan, setPlan] = useState<TransitPlan | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!req) return setPlan(null);
    const local = planFromTravel(req.from, req.to, req.travel, {
      city: req.city,
      fare: req.fare,
    });
    setPlan(local);
    // 걸어가기·택시로 정한 구간은 예시 그대로 (대안에 대중교통이 들어 있다)
    if (!user || serverOff || req.travel.mode !== "대중교통") return;
    let live = true;
    setLoading(true);
    const q = new URLSearchParams({
      fromLat: String(req.from.lat),
      fromLng: String(req.from.lng),
      fromName: req.from.name,
      toLat: String(req.to.lat),
      toLng: String(req.to.lng),
      toName: req.to.name,
    });
    auth
      .request<TransitPlan>("GET", `/transit?${q.toString()}`)
      .then((p) => {
        if (live && p?.best) setPlan(p);
      })
      .catch((e: { status?: number }) => {
        if (e?.status === 501) serverOff = true;
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [req, auth, user]);
  return { plan, loading };
}

export function TransitSheet({
  req,
  onClose,
}: {
  req: TransitRequest | null;
  onClose: () => void;
}) {
  useBackHandler(!!req, onClose);
  const { plan, loading } = usePlan(req);
  return (
    <Modal
      visible={!!req}
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
    >
      {req && plan ? (
        <Body req={req} plan={plan} loading={loading} onClose={onClose} />
      ) : null}
    </Modal>
  );
}

const SOURCE: Record<
  TransitPlan["source"],
  { label: string; bg: string; fg: string }
> = {
  google: { label: "실제 경로 · Google", bg: C.okBg, fg: C.free },
  sample: {
    label: "예시 경로 (실제 시간표 아님)",
    bg: C.reviewBg,
    fg: "#8a5a00",
  },
  estimate: { label: "거리로 추정", bg: C.warnBg, fg: C.spent },
};

const RIDE_ICON: Record<TransitLeg["mode"], string> = {
  walk: "🚶",
  subway: "🚇",
  train: "🚆",
  bus: "🚌",
  tram: "🚝",
  taxi: "🚕",
};

function Body({
  req,
  plan,
  loading,
  onClose,
}: {
  req: TransitRequest;
  plan: TransitPlan;
  loading: boolean;
  onClose: () => void;
}) {
  const [openAlt, setOpenAlt] = useState<number | null>(null);
  const src = SOURCE[plan.source];
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Row
        style={{
          paddingHorizontal: 16,
          paddingVertical: 12,
          backgroundColor: "#fff",
          borderBottomWidth: 1,
          borderBottomColor: C.line,
        }}
      >
        <Text
          style={[s.body, { fontWeight: "800", flex: 1 }]}
          numberOfLines={1}
        >
          이동 안내
        </Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          testID="transit-close"
        >
          <Text style={{ fontSize: 22, color: C.mute }}>✕</Text>
        </Pressable>
      </Row>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
        testID="transit-sheet"
      >
        <Card>
          {req.label ? <Sub>{req.label}</Sub> : null}
          <Text
            style={[s.body, { fontWeight: "800", fontSize: 17, marginTop: 2 }]}
          >
            {req.from.emoji ?? "📍"} {req.from.name}
          </Text>
          <Sub>↓</Sub>
          <Text style={[s.body, { fontWeight: "800", fontSize: 17 }]}>
            {req.to.emoji ?? "📍"} {req.to.name}
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 6,
              marginTop: 8,
              alignItems: "center",
            }}
          >
            <View
              style={{
                backgroundColor: src.bg,
                borderRadius: 999,
                paddingHorizontal: 8,
                paddingVertical: 3,
              }}
              testID={`transit-source-${plan.source}`}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: src.fg }}>
                {src.label}
              </Text>
            </View>
            {loading ? <Sub>실제 경로 찾는 중…</Sub> : null}
          </View>
        </Card>

        <Card testID="transit-best">
          <H>추천 경로</H>
          <Summary r={plan.best} />
          <Legs legs={plan.best.legs} />
          {plan.best.exit ? (
            <View
              style={{
                backgroundColor: "#f4f7fb",
                borderRadius: 10,
                padding: 10,
                marginTop: 4,
              }}
              testID="transit-exit"
            >
              <Text style={[s.body, { fontWeight: "700" }]}>
                🚪 내려서 나가는 곳
              </Text>
              <Sub>{plan.best.exit}</Sub>
              <Sub style={{ marginTop: 2 }}>
                출구 번호는 역마다 달라요. 개찰구 앞 '출구 안내도'에서 목적지
                이름을 찾거나, 아래 Google 지도 길찾기에서 확인해 주세요.
              </Sub>
            </View>
          ) : null}
        </Card>

        {plan.alternatives.length ? (
          <Card testID="transit-alts">
            <H>놓쳤을 때 · 다른 방법</H>
            {plan.alternatives.map((r, i) => (
              <View
                key={i}
                style={{
                  borderWidth: 1,
                  borderColor: C.line,
                  borderRadius: 12,
                  padding: 10,
                  marginTop: 8,
                }}
              >
                <Pressable
                  onPress={() => setOpenAlt(openAlt === i ? null : i)}
                  accessibilityRole="button"
                  testID={`transit-alt-${i}`}
                >
                  <Row>
                    <Text style={[s.body, { fontWeight: "700", flex: 1 }]}>
                      {i === 0 ? "① " : "② "}
                      {r.title}
                    </Text>
                    <Text style={s.sub}>
                      {openAlt === i ? "접기 ▲" : "자세히 ▼"}
                    </Text>
                  </Row>
                  <Summary r={r} compact />
                </Pressable>
                {openAlt === i ? <Legs legs={r.legs} /> : null}
              </View>
            ))}
          </Card>
        ) : null}

        <Card>
          <Sub>ⓘ {plan.notice}</Sub>
          <View style={{ marginTop: 8 }}>
            <Button
              small
              title="🧭 Google 지도에서 실시간 길찾기"
              onPress={() =>
                Linking.openURL(
                  directionsUrl(req.from, req.to, req.travel.mode),
                ).catch(() => {})
              }
              testID="transit-open-maps"
            />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

function Summary({ r, compact }: { r: TransitRoute; compact?: boolean }) {
  return (
    <Text
      style={[
        compact ? s.sub : s.body,
        { marginTop: 2, marginBottom: compact ? 0 : 8 },
      ]}
    >
      ⏱ 약 {r.minutes}분 · 💳 1인 {r.fare ? `약 ${won(r.fare)}` : "무료"}
      {r.legs.some((l) => l.mode !== "walk" && l.mode !== "taxi")
        ? ` · 환승 ${r.transfers ? `${r.transfers}번` : "없음"}`
        : ""}
    </Text>
  );
}

function Legs({ legs }: { legs: TransitLeg[] }) {
  return (
    <View style={{ marginTop: 6 }}>
      {legs.map((l, i) => {
        const ride = l.mode !== "walk" && l.mode !== "taxi";
        const color = l.color ?? (ride ? C.accent : "#c8ced6");
        return (
          <View
            key={i}
            style={{ flexDirection: "row", gap: 10 }}
            testID={`transit-leg-${i}`}
          >
            <View style={{ alignItems: "center", width: 30 }}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor: ride ? color : "#eef2f8",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 15 }}>{RIDE_ICON[l.mode]}</Text>
              </View>
              {i < legs.length - 1 ? (
                <View
                  style={{
                    width: ride ? 4 : 2,
                    flex: 1,
                    minHeight: 12,
                    backgroundColor: ride ? color : C.line,
                    borderRadius: 2,
                  }}
                />
              ) : null}
            </View>
            <View style={{ flex: 1, paddingBottom: 14 }}>
              {ride ? (
                <>
                  <Text style={[s.body, { fontWeight: "800" }]}>
                    {l.from}에서 타기
                  </Text>
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: 6,
                      marginTop: 4,
                      alignItems: "center",
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: color,
                        borderRadius: 6,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                      }}
                    >
                      <Text
                        style={{
                          color: "#fff",
                          fontWeight: "800",
                          fontSize: 13,
                        }}
                      >
                        {l.line ?? "대중교통"}
                      </Text>
                    </View>
                    {l.headsign ? (
                      <Text style={[s.body, { fontWeight: "700" }]}>
                        {l.headsign}
                      </Text>
                    ) : null}
                  </View>
                  <Sub style={{ marginTop: 4 }}>
                    {l.stops ? `${l.stops}정거장 · ` : ""}약 {l.minutes}분
                    {l.everyMin ? ` · ${l.everyMin}분마다 와요` : ""}
                  </Sub>
                  {l.note ? <Sub>{l.note}</Sub> : null}
                  <Text style={[s.body, { fontWeight: "700", marginTop: 4 }]}>
                    → {l.to}에서 내리기
                  </Text>
                </>
              ) : l.mode === "taxi" ? (
                <>
                  <Text style={[s.body, { fontWeight: "800" }]}>
                    택시 약 {l.minutes}분
                  </Text>
                  <Sub>
                    {l.from} → {l.to}
                  </Sub>
                  {l.note ? <Sub>{l.note}</Sub> : null}
                  <Sub>기사님께 목적지 이름(현지어)을 보여 주면 편해요.</Sub>
                </>
              ) : (
                <>
                  <Text style={[s.body, { fontWeight: "700" }]}>
                    걷기 약 {l.minutes}분
                    {l.meters
                      ? ` (${l.meters >= 1000 ? `${(l.meters / 1000).toFixed(1)}km` : `${Math.round(l.meters / 10) * 10}m`})`
                      : ""}
                  </Text>
                  <Sub>{l.from === l.to ? l.from : `${l.from} → ${l.to}`}</Sub>
                  {l.note ? <Sub>{l.note}</Sub> : null}
                </>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}
