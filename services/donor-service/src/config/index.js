module.exports = {
  port: Number(process.env.PORT || 3002),
  databaseUrl: process.env.DATABASE_URL || 'postgres://bloodlink:bloodlink@localhost:5434/donor_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  defaultWaitingDays: Number(process.env.DONOR_WAITING_DAYS || 90),
};
