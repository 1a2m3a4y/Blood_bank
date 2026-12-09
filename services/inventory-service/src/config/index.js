module.exports = {
  port: Number(process.env.PORT || 3003),
  databaseUrl: process.env.DATABASE_URL || 'postgres://bloodlink:bloodlink@localhost:5435/inventory_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  defaultWholeBloodExpiryDays: Number(process.env.UNIT_WHOLE_BLOOD_EXPIRY_DAYS || 35),
  expiringWarningDays: Number(process.env.UNIT_EXPIRING_WARNING_DAYS || 7),
};
