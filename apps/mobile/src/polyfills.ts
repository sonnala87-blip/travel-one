// Hermes에는 structuredClone이 없을 수 있다. 결제 엔진의 데이터는 모두 JSON으로 표현 가능하다.
const g = globalThis as { structuredClone?: <T>(v: T) => T };
if (typeof g.structuredClone !== 'function') {
  g.structuredClone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
}
