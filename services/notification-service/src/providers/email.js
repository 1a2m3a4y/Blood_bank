const nodemailer = require('nodemailer');
const config = require('../config');

class EmailProvider {
  constructor(options = {}) {
    this.from = options.emailFrom || config.emailFrom;
    this.logger = options.logger;

    if (options.transporter) {
      this.transporter = options.transporter;
    } else if (config.smtpHost && config.smtpUser) {
      this.transporter = nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        auth: {
          user: config.smtpUser,
          pass: config.smtpPass,
        },
      });
    } else {
      // Development/prototype JSON transport (no external SMTP required)
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
    }
  }

  async sendWithRetry({ to, subject, text }, maxAttempts = 3, baseDelayMs = 50) {
    let lastErr;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const info = await this.transporter.sendMail({
          from: this.from,
          to: to || 'dev-sink@bloodlink.local',
          subject,
          text,
        });
        return { success: true, messageId: info.messageId };
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, baseDelayMs * 2 ** (attempt - 1)));
        }
      }
    }
    if (this.logger) {
      this.logger.error({ err: lastErr, subject }, 'Email send failed after retries');
    }
    return { success: false, error: lastErr ? lastErr.message : 'Unknown email error' };
  }
}

module.exports = { EmailProvider };
