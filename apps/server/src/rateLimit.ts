/** 주소(IP)별 요청 횟수 제한 (고정 시간 창, 서버 메모리). 로그인·가입·재설정을 마구 두드리는 것을 막는다. */
export class RateLimiter {
  private hits = new Map<string, { n: number; resetAt: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly clock: () => number = Date.now,
  ) {}

  /** 허용하면 0, 막으면 다시 시도할 때까지 남은 초. */
  hit(key: string): number {
    const t = this.clock();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= t) {
      if (this.hits.size >= 10_000) for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
      this.hits.set(key, { n: 1, resetAt: t + this.windowMs });
      return 0;
    }
    cur.n++;
    return cur.n > this.max ? Math.max(1, Math.ceil((cur.resetAt - t) / 1000)) : 0;
  }
}
