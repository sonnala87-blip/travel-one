/**
 * 웹 미리보기: react-native-web의 Text는 forwardRef 객체라서 render를 감싼다
 * (내보내기 값은 바꿀 수 없게 묶여 있다).
 */
import type React from 'react';

export function patchText(wrap: (orig: React.ComponentType<object>) => React.ComponentType<object>): boolean {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const T = require('react-native-web/dist/exports/Text').default as { render?: (props: object, ref: unknown) => React.ReactNode };
  if (!T.render) return false;
  const orig = T.render;
  // wrap이 돌려준 컴포넌트는 Orig에 바뀐 props를 넘긴다: 여기서는 Orig 자리에 '원래 render를 부르는 함수'를 준다
  let ref: unknown = null;
  const Inner = ((p: object) => orig(p, ref)) as unknown as React.ComponentType<object>;
  const W = wrap(Inner) as unknown as (p: object) => React.ReactNode;
  T.render = (props: object, r: unknown) => {
    ref = r;
    // W는 createElement(Inner, …)를 돌려준다. 훅 순서를 지키려고 바로 펼쳐 부른다.
    const el = W(props) as React.ReactElement<object>;
    return orig(el.props, r);
  };
  return true;
}
