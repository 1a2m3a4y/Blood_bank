module.exports = {
  port: Number(process.env.PORT || 3004),
  databaseUrl: process.env.DATABASE_URL || 'postgres://bloodlink:bloodlink@localhost:5436/request_db',
  rabbitmqUrl: process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  donorServiceUrl: process.env.DONOR_SERVICE_URL || 'http://localhost:3002',
  inventoryServiceUrl: process.env.INVENTORY_SERVICE_URL || 'http://localhost:3003',
};
