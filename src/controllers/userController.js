const Joi = require('joi');
const User = require('../models/User');
const config = require('../config');
const { generateToken } = require('../middleware/auth');
const {
  successResponse,
  paginatedResponse,
  ValidationError,
  NotFoundError,
  ConflictError,
  UnauthorizedError,
  ForbiddenError
} = require('../utils/errors');
const logger = require('../utils/logger');

const registerSchema = Joi.object({
  username: Joi.string().min(3).max(50).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).max(100).required(),
  realName: Joi.string().min(1).max(100).required(),
  role: Joi.string().valid(...Object.values(config.roles)).optional(),
  phone: Joi.string().optional().allow(''),
  languages: Joi.array().items(
    Joi.object({
      code: Joi.string().required(),
      name: Joi.string().required(),
      proficiency: Joi.string().valid('native', 'professional', 'working', 'basic').optional()
    })
  ).optional(),
  specialization: Joi.array().items(Joi.string()).optional()
});

const loginSchema = Joi.object({
  username: Joi.string().required(),
  password: Joi.string().required()
});

const updateUserSchema = Joi.object({
  email: Joi.string().email().optional(),
  realName: Joi.string().min(1).max(100).optional(),
  phone: Joi.string().optional().allow(''),
  role: Joi.string().valid(...Object.values(config.roles)).optional(),
  status: Joi.string().valid('active', 'inactive', 'suspended').optional(),
  languages: Joi.array().items(
    Joi.object({
      code: Joi.string().required(),
      name: Joi.string().required(),
      proficiency: Joi.string().valid('native', 'professional', 'working', 'basic').optional()
    })
  ).optional(),
  specialization: Joi.array().items(Joi.string()).optional(),
  avatar: Joi.string().optional().allow('')
});

const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().min(6).max(100).required()
});

async function register(req, res, next) {
  try {
    const { error, value } = registerSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const existingUser = await User.findOne({
      $or: [{ username: value.username }, { email: value.email }]
    });
    
    if (existingUser) {
      throw new ConflictError('用户名或邮箱已存在');
    }
    
    const user = new User({
      ...value,
      createdBy: req.user ? req.user._id : null,
      role: value.role || config.roles.TRANSLATOR
    });
    
    await user.save();
    
    const userObj = user.toObject();
    delete userObj.password;
    
    logger.info(`User registered: ${user.username} (${user.role})`);
    
    return successResponse(res, {
      user: userObj,
      token: generateToken(user)
    }, '注册成功', 201);
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const user = await User.findOne({
      $or: [{ username: value.username }, { email: value.username }]
    }).select('+password');
    
    if (!user) {
      throw new UnauthorizedError('用户名或密码错误');
    }
    
    if (user.status !== 'active') {
      throw new ForbiddenError('账户已被禁用');
    }
    
    const isPasswordValid = await user.comparePassword(value.password);
    if (!isPasswordValid) {
      throw new UnauthorizedError('用户名或密码错误');
    }
    
    user.lastLoginAt = new Date();
    await user.save();
    
    const userObj = user.toObject();
    delete userObj.password;
    
    logger.info(`User login: ${user.username}`);
    
    return successResponse(res, {
      user: userObj,
      token: generateToken(user)
    }, '登录成功');
  } catch (err) {
    next(err);
  }
}

async function getCurrentUser(req, res, next) {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      throw new NotFoundError('用户不存在');
    }
    
    return successResponse(res, user, '获取用户信息成功');
  } catch (err) {
    next(err);
  }
}

async function getUserById(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      throw new NotFoundError('用户不存在');
    }
    
    return successResponse(res, user, '获取用户信息成功');
  } catch (err) {
    next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const {
      page = 1,
      limit = 20,
      role,
      status,
      search,
      language,
      specialization
    } = req.query;
    
    const query = {};
    
    if (role) query.role = role;
    if (status) query.status = status;
    if (language) query['languages.code'] = language.toUpperCase();
    if (specialization) query.specialization = specialization;
    
    if (search) {
      query.$or = [
        { username: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { realName: { $regex: search, $options: 'i' } }
      ];
    }
    
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    
    const [users, total] = await Promise.all([
      User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
      User.countDocuments(query)
    ]);
    
    return paginatedResponse(res, users, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const { error, value } = updateUserSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      throw new NotFoundError('用户不存在');
    }
    
    if (value.role && req.user.role !== config.roles.ADMIN) {
      if (req.user.role !== config.roles.PROJECT_MANAGER || 
          value.role === config.roles.ADMIN ||
          (targetUser.role === config.roles.ADMIN)) {
        throw new ForbiddenError('无权修改角色');
      }
    }
    
    if (value.email) {
      const existingUser = await User.findOne({ email: value.email, _id: { $ne: req.params.id } });
      if (existingUser) {
        throw new ConflictError('邮箱已被使用');
      }
    }
    
    targetUser.set({
      ...value,
      updatedBy: req.user._id
    });
    
    await targetUser.save();
    
    logger.info(`User ${targetUser.username} updated by ${req.user.username}`);
    
    return successResponse(res, targetUser, '更新成功');
  } catch (err) {
    next(err);
  }
}

async function updateCurrentUser(req, res, next) {
  try {
    const { error, value } = updateUserSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    delete value.role;
    delete value.status;
    
    if (value.email) {
      const existingUser = await User.findOne({ email: value.email, _id: { $ne: req.user._id } });
      if (existingUser) {
        throw new ConflictError('邮箱已被使用');
      }
    }
    
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { ...value, updatedBy: req.user._id },
      { new: true, runValidators: true }
    );
    
    return successResponse(res, user, '更新成功');
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { error, value } = changePasswordSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      throw new NotFoundError('用户不存在');
    }
    
    const isCurrentValid = await user.comparePassword(value.currentPassword);
    if (!isCurrentValid) {
      throw new ValidationError('当前密码不正确');
    }
    
    user.password = value.newPassword;
    await user.save();
    
    logger.info(`Password changed for user: ${user.username}`);
    
    return successResponse(res, null, '密码修改成功');
  } catch (err) {
    next(err);
  }
}

async function deleteUser(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      throw new NotFoundError('用户不存在');
    }
    
    if (user.role === config.roles.ADMIN && req.user.role !== config.roles.ADMIN) {
      throw new ForbiddenError('无权删除管理员');
    }
    
    await User.findByIdAndDelete(req.params.id);
    
    logger.warn(`User ${user.username} deleted by ${req.user.username}`);
    
    return successResponse(res, null, '删除成功');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  register,
  login,
  getCurrentUser,
  getUserById,
  listUsers,
  updateUser,
  updateCurrentUser,
  changePassword,
  deleteUser
};
