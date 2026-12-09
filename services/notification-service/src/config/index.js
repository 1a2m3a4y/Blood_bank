module.exports = {
  port: Number(process.env.PORT || 3005),
  databaseUrl: process.env.DATABASE_URL || 'postgres://bloodlink:bloodlink@localhost:5437/notification_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  emailFrom: process.env.EMAIL_FROM || 'noreply@bloodlink.local',
};
