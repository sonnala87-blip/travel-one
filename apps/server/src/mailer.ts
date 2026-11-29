/**
 * 메일 보내기 (비밀번호 재설정 코드).
 * 실제 발송 서비스(SES 등)는 연동 단계에서 붙인다. 개발 모드는 DevMailer가 메모리에 모아 두고 서버 로그에 남긴다.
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
