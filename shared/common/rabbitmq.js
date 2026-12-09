const amqp = require('amqplib');
const crypto = require('crypto');

const EXCHANGE_NAME = 'bloodlink.events';
const DLX_NAME = 'bloodlink.dlx';

class EventBus {
  constructor({ serviceName, url, logger }) {
    this.serviceName = serviceName;
    this.url = url || process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
    this.logger = logger;
    this.connection = null;
    this.channel = null;
    this.connecting = null;
  }

  async connect() {
    if (this.channel) return this.channel;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      try {
        this.connection = await amqp.connect(this.url);
        this.connection.on('close', () => {
          this.channel = null;
          this.connection = null;
        });
        this.connection.on('error', (err) => {
          if (this.logger) {
            this.logger.warn({ err }, 'RabbitMQ connection error');
          }
        });

        this.channel = await this.connection.createChannel();
        await this.channel.assertExchange(DLX_NAME, 'topic', { durable: true });
        await this.channel.assertExchange(EXCHANGE_NAME, 'topic', { durable: true });
        return this.channel;
      } finally {
        this.connecting = null;
      }
    })();

    return this.connecting;
  }

  buildEvent(eventType, payload, version = '1.0') {
    return {
      event_id: crypto.randomUUID(),
      event_type: eventType,
      occurred_at: new Date().toISOString(),
      version,
      payload,
    };
  }

  async publish(routingKey, payload, version = '1.0') {
    const event = this.buildEvent(routingKey, payload, version);
    try {
      const ch = await this.connect();
      const buffer = Buffer.from(JSON.stringify(event));
      ch.publish(EXCHANGE_NAME, routingKey, buffer, {
        persistent: true,
        contentType: 'application/json',
        messageId: event.event_id,
      });
      if (this.logger) {
        this.logger.info({ routingKey, eventId: event.event_id }, 'Published event');
      }
    } catch (err) {
      if (this.logger) {
        this.logger.warn({ err, routingKey }, 'Failed to publish event to RabbitMQ');
      }
    }
    return event;
  }

  async subscribe({ queue, routingKeys, handler, prefetch = 10 }) {
    const ch = await this.connect();
    await ch.assertQueue(queue, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': DLX_NAME,
      },
    });
    for (const key of routingKeys) {
      await ch.bindQueue(queue, EXCHANGE_NAME, key);
    }
    await ch.prefetch(prefetch);

    await ch.consume(queue, async (msg) => {
      if (!msg) return;
      try {
        const parsed = JSON.parse(msg.content.toString('utf8'));
        await handler(parsed, msg.fields.routingKey);
        ch.ack(msg);
      } catch (err) {
        if (this.logger) {
          this.logger.error({ err, queue }, 'Error processing RabbitMQ message; sending to DLX');
        }
        ch.nack(msg, false, false);
      }
    });
  }

  async close() {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch (_err) {
      // ignore close errors during shutdown
    } finally {
      this.channel = null;
      this.connection = null;
    }
  }
}

module.exports = {
  EXCHANGE_NAME,
  DLX_NAME,
  EventBus,
};
