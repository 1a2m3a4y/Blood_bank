module.exports = {
  port: Number(process.env.PORT || 3001),
  databaseUrl: process.env.DATABASE_URL || 'postgres://bloodlink:bloodlink@localhost:5433/identity_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  jwtSecret: process.env.JWT_SECRET || 'bloodlink-dev-super-secret-change-in-production',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'bloodlink-dev-refresh-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 10),
};
