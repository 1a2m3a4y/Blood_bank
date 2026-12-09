const jwt = require('jsonwebtoken');
const { UnauthorizedError, getJwtSecret } = require('@bloodlink/shared');

const PUBLIC_PATHS = [
  { method: 'POST', path: '/api/auth/register' },
  { method: 'POST', path: '/api/auth/bootstrap-admin' },
  { method: 'POST', path: '/api/auth/login' },
  { method: 'POST', path: '/api/auth/refresh' },
  { method: 'GET', path: '/health' },
];

function isPublicRoute(req) {
  const pathOnly = req.originalUrl.split('?')[0];
  return PUBLIC_PATHS.some((r) => r.method === req.method && r.path === pathOnly);
}

async function gatewayAuth(req, _res, next) {
  if (isPublicRoute(req)) {
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Missing Bearer token', 'UNAUTHORIZED'));
  }

  const token = authHeader.slice(7).trim();
  try {
    const payload = jwt.verify(token, getJwtSecret());
    const pathOnly = req.originalUrl.split('?')[0];
    if (payload.must_change_password && !(req.method === 'POST' && pathOnly === '/api/auth/change-password')) {
      return next(new UnauthorizedError('Change your temporary password before continuing', 'PASSWORD_CHANGE_REQUIRED'));
    }
    const identityUrl = process.env.IDENTITY_SERVICE_URL || 'http://localhost:3001';
    const sessionValidationEnabled = Boolean(process.env.SERVICE_INTERNAL_TOKEN);
    if (sessionValidationEnabled && payload.token_version === undefined) {
      return next(new UnauthorizedError('Token is missing its session version', 'INVALID_SESSION'));
    }
    if (sessionValidationEnabled && payload.sub && payload.token_version !== undefined) {
      const response = await fetch(`${identityUrl}/api/auth/internal/session`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-token': process.env.SERVICE_INTERNAL_TOKEN || '' },
        body: JSON.stringify({ id: payload.sub, token_version: payload.token_version }),
      });
      if (!response.ok) return next(new UnauthorizedError('Session revoked or account disabled', 'INVALID_SESSION'));
      const { user } = await response.json();
      if (user.must_change_password && !(req.method === 'POST' && pathOnly === '/api/auth/change-password')) {
        return next(new UnauthorizedError('Change your temporary password before continuing', 'PASSWORD_CHANGE_REQUIRED'));
      }
    }
    req.user = {
      id: payload.sub || payload.id,
      email: payload.email || '',
      role: payload.role,
    };
    req.headers['x-user-id'] = req.user.id;
    req.headers['x-user-role'] = req.user.role;
    req.headers['x-user-email'] = req.user.email;
    return next();
  } catch (_err) {
    return next(new UnauthorizedError('Invalid or expired token', 'INVALID_TOKEN'));
  }
}

module.exports = { gatewayAuth, isPublicRoute };
