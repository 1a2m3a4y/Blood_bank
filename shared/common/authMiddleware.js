const jwt = require('jsonwebtoken');
const { UnauthorizedError, ForbiddenError } = require('./errors');

function getJwtSecret() {
  return process.env.JWT_SECRET || 'bloodlink-dev-super-secret-change-in-production';
}

/**
 * Authenticates requests either via JWT Bearer token or Gateway-injected user headers.
 */
function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const payload = jwt.verify(token, getJwtSecret());
      req.user = {
        id: payload.sub || payload.id,
        email: payload.email,
        role: payload.role,
      };
      return next();
    } catch (_err) {
      return next(new UnauthorizedError('Invalid or expired token', 'INVALID_TOKEN'));
    }
  }

  const headerUserId = req.headers['x-user-id'];
  const headerUserRole = req.headers['x-user-role'];
  if (headerUserId && headerUserRole) {
    req.user = {
      id: headerUserId,
      email: req.headers['x-user-email'] || null,
      role: headerUserRole,
    };
    return next();
  }

  return next(new UnauthorizedError('Missing authentication token', 'UNAUTHORIZED'));
}

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ForbiddenError('You do not have permission to perform this action', 'FORBIDDEN'));
    }
    return next();
  };
}

module.exports = {
  authenticate,
  requireRole,
  getJwtSecret,
};
