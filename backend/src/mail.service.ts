import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;

  private getTransporter() {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'Smtpa.kei.keint.com',
        port: Number(process.env.SMTP_PORT || 25),
        secure: process.env.SMTP_SSL === 'true',
        tls: { rejectUnauthorized: false },
      });
    }
    return this.transporter;
  }

  /** Never throws: a mail failure must not break the cycle-count ingest. */
  async send(to: string[], subject: string, text: string): Promise<boolean> {
    if (to.length === 0) return false;
    try {
      await this.getTransporter().sendMail({
        from: process.env.SMTP_FROM || 'cmms-noreply@kmbl.com',
        to: to.join(','),
        subject,
        text,
      });
      return true;
    } catch (err) {
      this.logger.error(`Email send failed: ${(err as Error).message}`);
      return false;
    }
  }
}
