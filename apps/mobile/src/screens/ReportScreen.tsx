/** S-10 보고서·내보내기 */
import React, { useState } from 'react';
import { Platform, Share, Text, View } from 'react-native';
import { buildReport, toCSV, toExcelXml } from '@travel-one/core';
import { useApp } from '../store';
import { won } from '../format';
import { Button, Card, H, Progress, Row, Screen, Sub, s } from '../ui/kit';

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportScreen() {
  const { ledger: l, showToast } = useApp();
  const r = buildReport(l);
  const [busy, setBusy] = useState(false);

  const exportAs = async (format: 'csv' | 'xlsx') => {
    setBusy(true);
    try {
      const name = `${l.trip.tripId}-expenses.${format === 'csv' ? 'csv' : 'xls'}`;
      const content = format === 'csv' ? '﻿' + toCSV(l) : toExcelXml(l);
      if (Platform.OS === 'web') download(name, content, format === 'csv' ? 'text/csv' : 'application/vnd.ms-excel');
      else await Share.share({ title: name, message: content });
      showToast({ text: `${format.toUpperCase()} 내보내기 완료` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <H>{r.name}</H>
        <Sub>
          {r.period.start} ~ {r.period.end} · 기준 통화 {r.baseCurrency}
        </Sub>
        <Row style={{ marginTop: 12 }}>
          <Sub>실제 지출 / 예산</Sub>
          <Text style={[s.body, s.num]}>
            {won(r.actualSpent)} / {won(r.budget.total)}
          </Text>
        </Row>
        <Progress ratio={r.actualSpent / r.budget.total} />
        {[
          ['예상 최종 비용', r.projectedTotal],
          ['환불', r.refunded],
          ['해외 결제 수수료', r.fees],
          ['환율 차이', r.fxDifference],
        ].map(([k, v]) => (
          <Row key={k as string} style={{ paddingVertical: 4 }}>
            <Sub>{k as string}</Sub>
            <Text style={[s.body, s.num]}>{won(v as number)}</Text>
          </Row>
        ))}
      </Card>
      <Card>
        <H>카테고리별</H>
        {r.byCategory
          .filter((c) => c.spent || c.limit)
          .map((c) => (
            <Row key={c.category} style={{ paddingVertical: 4 }}>
              <Text style={s.body}>{c.category}</Text>
              <Sub>
                {won(c.spent)}
                {c.limit != null ? ` / ${won(c.limit)}` : ''}
              </Sub>
            </Row>
          ))}
      </Card>
      <Card>
        <H>일자별 (일정 외 지출)</H>
        {r.byDay.map((d) => (
          <Row key={d.date} style={{ paddingVertical: 4 }}>
            <Text style={s.body}>{d.date.slice(5).replace('-', '/')}</Text>
            <Sub>
              {won(d.spent)} / {won(d.limit)}
            </Sub>
          </Row>
        ))}
      </Card>
      <Card>
        <H>정산 요약</H>
        {r.settlement.transfers.length ? (
          r.settlement.transfers.map((t) => (
            <Text key={`${t.from}${t.to}`} style={s.body}>
              {l.trip.members.find((m) => m.id === t.from)?.name} → {l.trip.members.find((m) => m.id === t.to)?.name} {won(t.amount)}
            </Text>
          ))
        ) : (
          <Sub>정산할 금액이 없어요</Sub>
        )}
      </Card>
      <View style={{ gap: 8 }}>
        <Button title="CSV 내보내기" onPress={() => exportAs('csv')} disabled={busy} />
        <Button kind="secondary" title="Excel 내보내기" onPress={() => exportAs('xlsx')} disabled={busy} />
        <Sub>PDF는 1단계에서 서버 렌더러와 함께 붙여요.</Sub>
      </View>
    </Screen>
  );
}
