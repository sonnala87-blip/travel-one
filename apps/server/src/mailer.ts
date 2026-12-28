/**
 * 메일 보내기 (비밀번호 재설정 코드).
 * 운영은 BREVO_API_KEY·MAIL_FROM 환경 변수가 있으면 BrevoMailer, 개발 모드는 DevMailer가 메모리에 모아 두고 서버 로그에 남긴다.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(m: MailMessage): Promise<void>;
}

/** 개발·테스트용: 보낸 메일을 최근 50통까지 메모리에 둔다. */
export class DevMailer implements Mailer {
  readonly sent: Array<MailMessage & { at: string }> = [];
  constructor(private readonly log?: (m: MailMessage) => void) {}
  async send(m: MailMessage) {
    this.sent.push({ ...m, at: new Date().toISOString() });
    if (this.sent.length > 50) this.sent.shift();
    this.log?.(m);
  }
}

/** 발송 실패. 받는 사람·본문은 담지 않는다 (로그에 남아도 되게). */
export class MailSendError extends Error {
  constructor(readonly status: number) {
    super(`메일 발송 실패 (HTTP ${status})`);
  }
}

const toHtml = (t: string) => `<p>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`;

/** Brevo HTTPS API로 보낸다. Render 무료 서버는 SMTP 포트가 막혀 있어 API를 쓴다. */
export class BrevoMailer implements Mailer {
  constructor(
    private readonly cfg: { apiKey: string; from: string },
    private readonly fetchFn: typeof fetch = fetch,
  ) {}
  async send(m: MailMessage) {
    const res = await this.fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': this.cfg.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'Travel One', email: this.cfg.from }, to: [{ email: m.to }], subject: m.subject, textContent: m.text, htmlContent: toHtml(m.text) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new MailSendError(res.status);
  }
}

/** 둘 다 없으면 메일 없이 시작한다 (재설정은 503). 하나만 있으면 빠진 이름을 알리고 멈춘다. */
export function mailerFromEnv(env: Record<string, string | undefined>): Mailer | undefined {
  const apiKey = env.BREVO_API_KEY?.trim();
  const from = env.MAIL_FROM?.trim();
  if (!apiKey && !from) return undefined;
  if (!apiKey || !from) throw new Error(`메일 설정이 덜 됐습니다. 빠진 환경 변수: ${apiKey ? 'MAIL_FROM' : 'BREVO_API_KEY'}`);
  return new BrevoMailer({ apiKey, from });
}
