const jwt = require('jsonwebtoken');
const config = require('../config');
const User = require('../models/User');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

async function authenticate(req, res, next) {
  try {
    let token;
    
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }
    
    if (!token && req.cookies) {
      token = req.cookies.token;
    }
    
    if (!token) {
      throw new UnauthorizedError('缺少认证令牌');
    }
    
    const decoded = jwt.verify(token, config.jwt.secret);
    
    const user = await User.findById(decoded.userId)
      .select('+password')
      .where('status').equals('active');
    
    if (!user) {
      throw new UnauthorizedError('用户不存在或已被禁用');
    }
    
    user.lastLoginAt = new Date();
    await user.save();
    
    req.user = user;
    req.userId = user._id;
    req.userRole = user.role;
    
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      next(new UnauthorizedError('认证令牌无效或已过期'));
    } else {
      next(error);
    }
  }
}

function generateToken(user) {
  return jwt.sign(
    {
      userId: user._id,
      username: user.username,
      role: user.role,
      email: user.email
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('未登录'));
    }
    
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ForbiddenError(`需要以下角色之一: ${allowedRoles.join(', ')}`));
    }
    
    next();
  };
}

function requireAnyRole(rolesArray) {
  return requireRole(...rolesArray);
}

function requireAdminOrManager(req, res, next) {
  return requireRole(config.roles.ADMIN, config.roles.PROJECT_MANAGER)(req, res, next);
}

function requireAdmin(req, res, next) {
  return requireRole(config.roles.ADMIN)(req, res, next);
}

function requireProjectMembership(req, res, next) {
  if (!req.user || !req.project) {
    return next(new ForbiddenError('项目访问被拒绝'));
  }
  
  const userId = req.user._id.toString();
  const project = req.project;
  
  const isManager = project.projectManager && project.projectManager.toString() === userId;
  const isClient = project.client && project.client.toString() === userId;
  const isTranslator = project.assignedTranslators && project.assignedTranslators.some(id => id.toString() === userId);
  const isReviewer = project.assignedReviewers && project.assignedReviewers.some(id => id.toString() === userId);
  const isAdmin = req.user.role === config.roles.ADMIN;
  
  if (!isAdmin && !isManager && !isClient && !isTranslator && !isReviewer) {
    return next(new ForbiddenError('您不是此项目的成员'));
  }
  
  req.isProjectAdmin = isAdmin || isManager;
  req.isProjectMember = true;
  
  next();
}

function canViewUserData(req, res, next) {
  const targetUserId = req.params.id;
  const currentUser = req.user;
  
  if (!currentUser) {
    return next(new UnauthorizedError('未登录'));
  }
  
  if (currentUser.role === config.roles.ADMIN) {
    return next();
  }
  
  if (targetUserId && currentUser._id.toString() === targetUserId) {
    return next();
  }
  
  if (currentUser.role === config.roles.PROJECT_MANAGER) {
    return next();
  }
  
  return next(new ForbiddenError('无权查看此用户数据'));
}

module.exports = {
  authenticate,
  generateToken,
  requireRole,
  requireAnyRole,
  requireAdminOrManager,
  requireAdmin,
  requireProjectMembership,
  canViewUserData
};
