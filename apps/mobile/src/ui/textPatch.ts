/** 앱(안드로이드·iOS): react-native 모듈의 Text를 바꾼다. 웹은 textPatch.web.ts. */
import type React from 'react';

export function patchText(wrap: (orig: React.ComponentType<object>) => React.ComponentType<object>): boolean {
  // import * 는 복사본일 수 있어서, 다른 파일들이 읽는 진짜 모듈 객체를 바꾼다
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native') as Record<string, unknown>;
  const W = wrap(mod.Text as React.ComponentType<object>);
  Object.defineProperty(mod, 'Text', { configurable: true, enumerable: true, get: () => W });
  return true;
}
