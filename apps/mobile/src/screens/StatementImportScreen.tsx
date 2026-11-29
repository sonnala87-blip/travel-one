/** 카드 명세서(이용내역) 파일 올리기: 확정 금액·환율 반영, 알림으로 못 잡은 결제 추가 */
import React, { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { readSheet } from 'read-excel-file/universal';
import { parseStatement, type StatementParseResult } from '@travel-one/core';
import { decodeBytes } from '../cardAlerts';
import { useApp } from '../store';
import { money } from '../format';
import { Button, Card, H, Row, Screen, Sub, s } from '../ui/kit';
import { C } from '../ui/theme';

const COL_LABEL: Record<string, string> = { date: '이용일', time: '시간', merchant: '가맹점', localAmount: '현지 금액', currency: '통화', baseAmount: '원화 금액', card: '카드', approvalNo: '승인번호', status: '구분', fee: '수수료', rate: '환율' };

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function readPicked(a: DocumentPicker.DocumentPickerAsset): Promise<Uint8Array> {
  if (Platform.OS === 'web' && a.file) return new Uint8Array(await a.file.arrayBuffer());
  return b64ToBytes(await FS.readAsStringAsync(a.uri, { encoding: FS.EncodingType.Base64 }));
}

export function StatementImportScreen() {
  const { ledger: l, ingest, showToast } = useApp();
  const [result, setResult] = useState<StatementParseResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    setError(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'text/plain', 'text/html', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '*/*'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      const bytes = await readPicked(a);
      const opts = { baseCurrency: l.trip.baseCurrency, defaultYear: Number(l.trip.startDate.slice(0, 4)) };
      // .xlsx는 zip(PK로 시작)
      const isXlsx = bytes[0] === 0x50 && bytes[1] === 0x4b;
      let parsed: StatementParseResult;
      if (isXlsx) {
        const rows = await readSheet(bytes);
        parsed = parseStatement(rows.map((row) => row.map((c) => (c instanceof Date ? c.toISOString().slice(0, 16).replace('T', ' ') : c == null ? '' : String(c)))), opts);
      } else {
        const d = decodeBytes(bytes);
        if (!d) throw new Error('글자 인코딩을 읽지 못했어요. 엑셀에서 CSV(UTF-8)로 저장해 다시 올려 주세요');
        parsed = parseStatement(d.text, opts);
      }
      setFileName(a.name);
      setResult(parsed);
    } catch (e) {
      setError((e as Error).message || '파일을 읽지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const doImport = () => {
    if (!result?.signals.length) return;
    const before = l.list().length;
    const rs = ingest(result.signals);
    const added = l.list().length - before;
    const confirmed = rs.filter((x) => x.action === 'updated' || x.action === 'merged').length;
    showToast({ text: `명세서 ${rs.length}건 반영 · 확정 ${confirmed}건, 새로 추가 ${added}건` });
    setResult(null);
    setFileName(null);
  };

  const ok = result?.rows.filter((r) => r.status === 'ok') ?? [];
  const skipped = result?.rows.filter((r) => r.status !== 'ok') ?? [];

  return (
    <Screen>
      <Card>
        <H>카드 명세서 올리기</H>
        <Sub>카드사 홈페이지·앱에서 이용내역을 CSV나 엑셀로 내려받아 올려 주세요. 승인 알림으로 등록한 결제는 실제 청구 금액·환율로 확정되고, 알림으로 못 잡은 결제는 새로 추가돼요. 카드 번호는 끝 4자리만 남겨요.</Sub>
        <View style={{ marginTop: 12 }}>
          <Button title={busy ? '읽는 중…' : '파일 고르기'} onPress={pick} disabled={busy} testID="pick-statement" />
        </View>
        {error ? <Text style={[s.body, { color: C.spent, marginTop: 8 }]}>{error}</Text> : null}
      </Card>

      {result ? (
        <Card>
          <H>{fileName}</H>
          {result.signals.length ? (
            <>
              <Sub>
                찾은 열: {Object.keys(result.columns).map((k) => COL_LABEL[k] ?? k).join(', ')}
              </Sub>
              <Sub style={{ marginTop: 4 }}>
                결제 {ok.length}건{skipped.length ? ` · 건너뜀 ${skipped.length}건 (${[...new Set(skipped.map((x) => x.reason))].join(', ')})` : ''}
              </Sub>
              <View style={{ marginTop: 10 }}>
                {result.signals.slice(0, 8).map((sg, i) => (
                  <Row key={i} style={{ paddingVertical: 4 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.body} numberOfLines={1}>
                        {sg.kind === 'refund' ? '↩︎ ' : ''}
                        {sg.merchantName}
                      </Text>
                      <Sub>{sg.occurredAt.slice(5, 10).replace('-', '/')}</Sub>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.body, s.num]}>{money(sg.amount, sg.currency)}</Text>
                      {sg.confirmedBaseAmount != null && sg.currency !== l.trip.baseCurrency ? <Sub>{money(sg.confirmedBaseAmount, l.trip.baseCurrency)}</Sub> : null}
                    </View>
                  </Row>
                ))}
                {result.signals.length > 8 ? <Sub>외 {result.signals.length - 8}건</Sub> : null}
              </View>
              <View style={{ marginTop: 12 }}>
                <Button title={`${result.signals.length}건 가져오기`} onPress={doImport} testID="import-statement" />
              </View>
            </>
          ) : (
            <Text style={[s.body, { color: C.spent }]}>{result.rows[0]?.reason ?? '결제 행을 찾지 못했어요'}</Text>
          )}
        </Card>
      ) : null}
    </Screen>
  );
}
