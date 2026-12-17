/**
 * S-09 동행·정산.
 * 정산 방식 선택 (Son 2026-12-17): '멤버별로' = 각자 낸 돈·분담·차액 표, '같이 쓰고 나누기' = 공동 경비 모아 보고 송금 추천.
 * 고른 방식은 여행마다 이 기기에 저장.
 */
import React, { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useApp } from "../store";
import { money, won } from "../format";
import {
  Button,
  Card,
  Empty,
  H,
  Row,
  Screen,
  Segmented,
  Sub,
  s,
} from "../ui/kit";
import { C } from "../ui/theme";
import { TxRow } from "./TransactionsScreen";
import { ShareCard } from "./ShareCard";
import type { Nav } from "../navigation";

export function SettlementScreen() {
  const { ledger: l } = useApp();
  const nav = useNavigation<Nav>();
  const r = l.settlement();
  const name = (id: string) =>
    l.trip.members.find((m) => m.id === id)?.name ?? id;
  const [paid, setPaid] = useState<Set<string>>(new Set());
  const shared = l.list().filter((t) => l.isShared(t) && !t.refundOf);
  type Mode = "members" | "pool";
  const KEY = `travel-one/settle-mode/${l.trip.tripId}`;
  const [mode, setModeState] = useState<Mode>("pool");
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => (v === "members" || v === "pool") && setModeState(v))
      .catch(() => {});
  }, [KEY]);
  const setMode = (m: Mode) => {
    setModeState(m);
    AsyncStorage.setItem(KEY, m).catch(() => {});
  };

  return (
    <Screen>
      <ShareCard />
      <Card testID="settle-mode">
        <H>정산 방식</H>
        <Segmented<Mode>
          value={mode}
          onChange={setMode}
          options={[
            { value: "members", label: "멤버별로" },
            { value: "pool", label: "같이 쓰고 나누기" },
          ]}
        />
        <Sub style={{ marginTop: 6 }}>
          {mode === "members"
            ? "각자 쓴 돈을 사람별로 따로 봐요. 누가 얼마 냈고 얼마를 나눠 내야 하는지 표로 보여 줘요."
            : "같이 쓴 돈(공동 경비)을 모아서 똑같이 나누고, 누가 누구에게 얼마 보내면 되는지 바로 계산해요."}
        </Sub>
      </Card>
      {mode === "members" ? (
        <Card>
          <H>멤버별</H>
          <Row style={{ paddingBottom: 6 }}>
            <Sub style={{ flex: 1 }}>멤버</Sub>
            <Sub style={{ width: 90, textAlign: "right" }}>결제</Sub>
            <Sub style={{ width: 90, textAlign: "right" }}>분담</Sub>
            <Sub style={{ width: 90, textAlign: "right" }}>차액</Sub>
          </Row>
          {l.trip.members.map((m) => (
            <Row key={m.id} style={{ paddingVertical: 6 }}>
              <Text style={[s.body, { flex: 1 }]}>{m.name}</Text>
              <Text style={[s.body, s.num, { width: 90, textAlign: "right" }]}>
                {won(r.paid[m.id] ?? 0)}
              </Text>
              <Text style={[s.body, s.num, { width: 90, textAlign: "right" }]}>
                {won(r.share[m.id] ?? 0)}
              </Text>
              <Text
                style={[
                  s.body,
                  s.num,
                  {
                    width: 90,
                    textAlign: "right",
                    color: (r.net[m.id] ?? 0) >= 0 ? C.free : C.spent,
                  },
                ]}
              >
                {won(r.net[m.id] ?? 0)}
              </Text>
            </Row>
          ))}
        </Card>
      ) : null}

      {mode === "pool" ? (
        <>
          <Card>
            <H>송금 추천</H>
            {r.transfers.length === 0 ? (
              <Empty text="정산할 금액이 없어요" />
            ) : null}
            {r.transfers.map((x) => {
              const k = `${x.from}>${x.to}>${x.amount}`;
              const done = paid.has(k);
              return (
                <Row key={k} style={{ paddingVertical: 8 }}>
                  <Text
                    style={[
                      s.body,
                      { flex: 1 },
                      done && {
                        textDecorationLine: "line-through",
                        color: C.mute,
                      },
                    ]}
                  >
                    {name(x.from)} → {name(x.to)}{" "}
                    <Text style={s.num}>{won(x.amount)}</Text>
                  </Text>
                  <Button
                    small
                    kind={done ? "ghost" : "secondary"}
                    title={done ? "송금 완료됨" : "송금 완료"}
                    onPress={() => setPaid((p) => new Set(p).add(k))}
                  />
                </Row>
              );
            })}
            <Sub style={{ marginTop: 6 }}>
              실제 송금은 앱 밖(은행·송금 앱)에서 해요.
            </Sub>
          </Card>

          <Card style={{ paddingVertical: 4 }}>
            <View style={{ paddingTop: 12 }}>
              <H>공동 경비</H>
            </View>
            {shared.length === 0 ? <Empty text="공동 경비가 없어요" /> : null}
            {shared.map((t) => (
              <TxRow
                key={t.transactionId}
                t={t}
                onPress={() =>
                  nav.navigate("TxDetail", { id: t.transactionId })
                }
              />
            ))}
            {shared.length ? (
              <Sub style={{ paddingBottom: 12 }}>
                합계{" "}
                {money(
                  shared.reduce((a, t) => a + l.effectiveAmount(t), 0),
                  l.trip.baseCurrency,
                )}{" "}
                · 개인 예산에는 내 분담액만 들어가요
              </Sub>
            ) : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
