const { AppError, ValidationError } = require('../utils/errors');
const logger = require('../utils/logger');
const { MulterError } = require('multer');

function notFoundHandler(req, res, next) {
  res.status(404).json({
    success: false,
    message: `路由 ${req.method} ${req.originalUrl} 不存在`,
    error: {
      code: 'ROUTE_NOT_FOUND',
      details: null
    }
  });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let error = err;

  if (!(err instanceof AppError)) {
    if (err.name === 'ValidationError' && err.errors) {
      const messages = Object.values(err.errors).map(e => e.message);
      error = new ValidationError(messages.join('; '), err.errors);
    } else if (err.name === 'CastError') {
      error = new ValidationError(`无效的ID格式: ${err.value}`);
    } else if (err.code === 11000) {
      const keyPattern = Object.keys(err.keyPattern || {}).join(', ');
      error = new AppError(`数据重复冲突: ${keyPattern}`, 409, 'DUPLICATE_KEY');
    } else if (err instanceof MulterError) {
      error = new ValidationError(`文件上传错误: ${err.message}`);
    } else if (err.name === 'JsonWebTokenError') {
      error = new AppError('无效的认证令牌', 401, 'INVALID_TOKEN');
    } else if (err.name === 'TokenExpiredError') {
      error = new AppError('认证令牌已过期', 401, 'TOKEN_EXPIRED');
    } else if (err.type === 'entity.parse.failed') {
      error = new ValidationError('无效的JSON格式');
    } else {
      const message = err.message || '服务器内部错误';
      error = new AppError(message, 500, 'INTERNAL_SERVER_ERROR');
    }
  }

  if (error.statusCode === 500) {
    logger.error(`[${error.code || 'INTERNAL_ERROR'}] ${error.message}`, {
      stack: err.stack,
      url: req.originalUrl,
      method: req.method,
      user: req.user ? req.user.username : 'anonymous'
    });
  } else if (error.statusCode >= 400) {
    logger.warn(`[${error.code || 'CLIENT_ERROR'}] ${req.method} ${req.originalUrl} - ${error.message}`, {
      user: req.user ? req.user.username : 'anonymous'
    });
  }

  const responseBody = {
    success: false,
    message: error.message,
    error: {
      code: error.code,
      statusCode: error.statusCode
    }
  };

  if (error.errors) {
    responseBody.error.details = error.errors;
  }

  if (process.env.NODE_ENV === 'development' && error.statusCode === 500 && err.stack) {
    responseBody.error.stack = err.stack.split('\n').slice(0, 10);
  }

  res.status(error.statusCode || 500).json(responseBody);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
