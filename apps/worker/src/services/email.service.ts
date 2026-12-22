import nodemailer, { type Transporter } from 'nodemailer';

export interface OutboundEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  messageId: string;
}

export interface EmailTransport {
  send: (email: OutboundEmail) => Promise<EmailSendResult>;
  close: () => void;
}

export interface SmtpTransportConfig {
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user?: string;
  password?: string;
}

export function createNodemailerTransport(config: SmtpTransportConfig): EmailTransport {
  const hasAuth = Boolean(config.user && config.password);
  const transporter: Transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
    ...(hasAuth
      ? {
          auth: {
            user: config.user,
            pass: config.password,
          },
        }
      : {}),
  });

  return {
    async send(email: OutboundEmail): Promise<EmailSendResult> {
      const info = await transporter.sendMail({
        from: config.from,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
      });
      return {
        messageId: String(info.messageId ?? ''),
      };
    },

    close(): void {
      transporter.close();
    },
  };
}
