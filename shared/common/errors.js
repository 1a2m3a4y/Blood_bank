class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message = 'Validation failed', code = 'VALIDATION_ERROR', details = undefined) {
    super(400, code, message, details);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', code = 'UNAUTHORIZED') {
    super(401, code, message);
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions', code = 'FORBIDDEN') {
    super(403, code, message);
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Resource not found', code = 'NOT_FOUND') {
    super(404, code, message);
  }
}

class ConflictError extends AppError {
  constructor(message = 'Conflict detected', code = 'CONFLICT') {
    super(409, code, message);
  }
}

/**
 * Express error handler middleware.
 * Ensures all errors use the standard BloodLink error envelope:
 * { error: { code, message } }
 */
function createErrorHandler(logger) {
  return (err, req, res, _next) => {
    if (err instanceof AppError) {
      if (err.statusCode >= 500 && logger) {
        logger.error({ err, path: req.originalUrl }, err.message);
      }
      const payload = {
        error: {
          code: err.code,
          message: err.message,
        },
      };
      if (err.details) {
        payload.error.details = err.details;
      }
      return res.status(err.statusCode).json(payload);
    }

    if (err && err.name === 'ZodError') {
      const issues = err.issues || err.errors || [];
      const message = issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`).join('; ');
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: message || 'Invalid request payload',
        },
      });
    }

    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body',
        },
      });
    }

    if (logger) {
      logger.error({ err, path: req.originalUrl }, 'Unhandled error');
    }

    return res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  };
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  createErrorHandler,
};
