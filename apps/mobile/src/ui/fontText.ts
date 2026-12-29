/**
 * 고른 글씨체를 앱 전체 글자에 입힌다.
 *
 * React Native에는 '앱 전체 기본 글꼴'이 없어서, react-native의 Text를 한 번 감싼 것으로 바꿔 둔다.
 * 글자마다 fontFamily가 따로 없으면: 굵고(700 이상) 큰(C.headMin, 보통 17 이상) 글자는 제목 글꼴, 나머지는 본문 글꼴.
 * 제목 글꼴이 원래 두꺼운 글꼴(주아·검은고딕 등)이면 가짜 굵게를 빼서 번지지 않게 한다.
 * 고른 글꼴이 아직 없으면(내려받는 중) 휴대폰 기본 글꼴 그대로.
 */
import React from 'react';
import * as RN from 'react-native';
import { C } from './theme';
import { patchText } from './textPatch';

let installed = false;

const isHeading = (st: RN.TextStyle) => {
  const w = st.fontWeight;
  const heavy = w === 'bold' || (typeof w === 'number' ? w >= 700 : typeof w === 'string' && /^[7-9]00$/.test(w));
  return heavy && (st.fontSize ?? 14) >= C.headMin;
};

export function fontStyleFor(style: RN.StyleProp<RN.TextStyle>): RN.TextStyle | null {
  if (!C.fontHead && !C.fontBody) return null;
  const st = (RN.StyleSheet.flatten(style) ?? {}) as RN.TextStyle;
  if (st.fontFamily) return null;
  if (isHeading(st) && C.fontHead) return C.headPlain ? { fontFamily: C.fontHead, fontWeight: 'normal' } : { fontFamily: C.fontHead };
  if (C.fontBody) return { fontFamily: C.fontBody };
  return null;
}

export function installFontText() {
  if (installed) return;
  installed = true;
  try {
    patchText((Orig) => {
      function FontText(props: RN.TextProps) {
        const add = fontStyleFor(props.style);
        return React.createElement(Orig, add ? { ...props, style: [props.style, add] } : props);
      }
      FontText.displayName = 'Text';
      return FontText as React.ComponentType<object>;
    });
  } catch {
    // 바꿀 수 없으면 휴대폰 기본 글꼴 그대로
  }
}
