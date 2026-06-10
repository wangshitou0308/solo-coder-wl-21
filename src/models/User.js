const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('../config');

const { Schema } = mongoose;

const userSchema = new Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    minlength: 3,
    maxlength: 50,
    index: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    match: [/^\S+@\S+\.\S+$/, '请输入有效的邮箱地址']
  },
  password: {
    type: String,
    required: true,
    select: false,
    minlength: 6
  },
  realName: {
    type: String,
    required: true,
    trim: true
  },
  role: {
    type: String,
    required: true,
    enum: Object.values(config.roles),
    default: config.roles.TRANSLATOR,
    index: true
  },
  avatar: {
    type: String,
    default: ''
  },
  phone: {
    type: String,
    default: ''
  },
  languages: {
    type: [{
      code: String,
      name: String,
      proficiency: {
        type: String,
        enum: ['native', 'professional', 'working', 'basic'],
        default: 'working'
      }
    }],
    default: []
  },
  specialization: {
    type: [String],
    default: []
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'suspended'],
    default: 'active'
  },
  lastLoginAt: {
    type: Date
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  updatedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

userSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.virtual('roleName').get(function() {
  const roleMap = {
    [config.roles.ADMIN]: '平台管理员',
    [config.roles.PROJECT_MANAGER]: '项目经理',
    [config.roles.TRANSLATOR]: '译员',
    [config.roles.REVIEWER]: '审校',
    [config.roles.CLIENT]: '客户'
  };
  return roleMap[this.role] || this.role;
});

userSchema.index({ role: 1, status: 1 });

module.exports = mongoose.model('User', userSchema);
