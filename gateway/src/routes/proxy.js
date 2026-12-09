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

function mountProxies(app, targets) {
  const routes = [
    { prefix: '/api/auth', target: targets.identity },
    { prefix: '/api/admin', target: targets.identity },
    { prefix: '/api/donors', target: targets.donor },
    { prefix: '/api/units', target: targets.inventory },
    { prefix: '/api/requests', target: targets.request },
    { prefix: '/api/bank', target: targets.request },
    { prefix: '/api/donor', target: targets.request },
    { prefix: '/api/notifications', target: targets.notification },
  ];

  for (const { prefix, target } of routes) {
    app.use(
      prefix,
      createProxyMiddleware({
        target,
        changeOrigin: true,
        pathRewrite: (path) => `${prefix}${path}`,
      })
    );
  }
}

module.exports = { getServiceTargets, mountProxies };
