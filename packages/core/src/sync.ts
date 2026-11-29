/**
 * SyncQueue: 오프라인에서 등록한 거래를 서버로 보내는 대기열 (2.4 동기화와 충돌 처리).
 *
 * - 각 작업은 Idempotency-Key를 가져 재전송해도 서버에 한 번만 반영된다.
 * - 수정·삭제는 If-Match(version)로 낙관적 잠금. 409면 서버 값을 받아 사용자 수정이 우선하도록 재시도한다.
 */

export interface SyncOperation {
  idempotencyKey: string;
  method: 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  path: string;
  body?: unknown;
  ifMatch?: number;
  attempts: number;
}

export interface SyncResponse {
  status: number;
  body?: unknown;
}

export type SyncTransport = (op: SyncOperation) => Promise<SyncResponse>;

export interface FlushResult {
  sent: number;
  failed: number;
  conflicts: SyncOperation[];
  remaining: number;
}

let keySeq = 0;
export function newIdempotencyKey(prefix = 'op'): string {
  keySeq++;
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${keySeq}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${rnd}`;
}

export class SyncQueue {
  private ops: SyncOperation[] = [];
  online = true;
  maxAttempts = 5;

  constructor(private transport: SyncTransport) {}

  get pending(): readonly SyncOperation[] {
    return this.ops;
  }

  enqueue(op: Omit<SyncOperation, 'attempts' | 'idempotencyKey'> & { idempotencyKey?: string }): SyncOperation {
    const full: SyncOperation = { ...op, idempotencyKey: op.idempotencyKey ?? newIdempotencyKey(), attempts: 0 };
    this.ops.push(full);
    return full;
  }

  /** 온라인이면 순서대로 전송. 네트워크 오류·5xx는 대기열에 남기고, 409는 충돌 목록으로 돌려준다. */
  async flush(): Promise<FlushResult> {
    const res: FlushResult = { sent: 0, failed: 0, conflicts: [], remaining: 0 };
    if (!this.online) {
      res.remaining = this.ops.length;
      return res;
    }
    const keep: SyncOperation[] = [];
    for (const op of this.ops) {
      op.attempts++;
      try {
        const r = await this.transport(op);
        if (r.status < 300) res.sent++;
        else if (r.status === 409 || r.status === 412) res.conflicts.push(op);
        else if (r.status >= 500 && op.attempts < this.maxAttempts) keep.push(op);
        else res.failed++;
      } catch {
        if (op.attempts < this.maxAttempts) keep.push(op);
        else res.failed++;
      }
    }
    this.ops = keep;
    res.remaining = keep.length;
    return res;
  }
}
