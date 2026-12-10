const { createProxyMiddleware } = require('http-proxy-middleware');

function getServiceTargets(overrides = {}) {
  return {
    identity: overrides.identity || process.env.IDENTITY_SERVICE_URL || 'http://localhost:3001',
    donor: overrides.donor || process.env.DONOR_SERVICE_URL || 'http://localhost:3002',
    inventory: overrides.inventory || process.env.INVENTORY_SERVICE_URL || 'http://localhost:3003',
    request: overrides.request || process.env.REQUEST_SERVICE_URL || 'http://localhost:3004',
    notification:
      overrides.notification || process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3005',
  };
}

function mountProxies(app, targets, discovery) {
  const routes = [
    { prefix: '/api/auth', service: 'identity-service', target: targets.identity },
    { prefix: '/api/admin', service: 'identity-service', target: targets.identity },
    { prefix: '/api/donors', service: 'donor-service', target: targets.donor },
    { prefix: '/api/units', service: 'inventory-service', target: targets.inventory },
    { prefix: '/api/requests', service: 'request-service', target: targets.request },
    { prefix: '/api/bank', service: 'request-service', target: targets.request },
    { prefix: '/api/donor', service: 'request-service', target: targets.request },
    { prefix: '/api/notifications', service: 'notification-service', target: targets.notification },
  ];

  for (const { prefix, service, target } of routes) {
    app.use(
      prefix,
      createProxyMiddleware({
        target,
        ...(discovery ? { router: () => discovery.resolveService(service) || target } : {}),
        changeOrigin: true,
        pathRewrite: (path) => `${prefix}${path}`,
      })
    );
  }
}

module.exports = { getServiceTargets, mountProxies };
