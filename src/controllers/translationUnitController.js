const Joi = require('joi');
const TranslationUnit = require('../models/TranslationUnit');
const Project = require('../models/Project');
const User = require('../models/User');
const TranslationMemory = require('../models/TranslationMemory');
const config = require('../config');
const {
  successResponse,
  paginatedResponse,
  ValidationError,
  NotFoundError,
  ForbiddenError,
  AppError
} = require('../utils/errors');
const logger = require('../utils/logger');
const { matchTermsInText, checkTermCompliance } = require('../services/termMatchingService');
const { getBestMatch, findSimilarMatches, addToMemory } = require('../services/translationMemoryService');

const assignSchema = Joi.object({
  unitIds: Joi.array().items(Joi.string()).min(1).required(),
  translatorId: Joi.string().optional(),
  reviewerId: Joi.string().optional()
});

const claimSchema = Joi.object({
  unitIds: Joi.array().items(Joi.string()).min(1).required()
});

const submitTranslationSchema = Joi.object({
  targetText: Joi.string().required().allow(''),
  comment: Joi.string().optional().allow('')
});

const reviewSchema = Joi.object({
  action: Joi.string().valid('approve', 'reject').required(),
  targetText: Joi.string().optional().allow(''),
  comment: Joi.string().when('action', { is: 'reject', then: Joi.required(), otherwise: Joi.optional() })
});

function canAccessUnit(user, unit) {
  if (user.role === config.roles.ADMIN) return true;
  if (user.role === config.roles.PROJECT_MANAGER) {
    return unit.project && unit.project.projectManager && 
           unit.project.projectManager.toString() === user._id.toString();
  }
  if (user.role === config.roles.CLIENT) {
    return unit.project && unit.project.client && 
           unit.project.client.toString() === user._id.toString();
  }
  return false;
}

async function getTaskPool(req, res, next) {
  try {
    const {
      page = 1,
      limit = 50,
      projectId,
      targetLang,
      sourceLang,
      status,
      fileId,
      search
    } = req.query;
    
    const query = {
      status: status || config.translationUnitStatus.PENDING,
      claimedBy: null,
      assignedTranslator: null
    };
    
    if (projectId) query.project = projectId;
    if (fileId) query.file = fileId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['targetLanguage.code'] = targetLang.toUpperCase();
    
    if (req.user.role === config.roles.TRANSLATOR) {
      const userLangs = req.user.languages.map(l => l.code.toUpperCase());
      if (userLangs.length > 0 && targetLang) {
        if (!userLangs.includes(targetLang.toUpperCase())) {
          return paginatedResponse(res, [], page, limit, 0);
        }
      }
    }
    
    if (search) {
      query.sourceText = { $regex: search, $options: 'i' };
    }
    
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    
    const [units, total] = await Promise.all([
      TranslationUnit.find(query)
        .populate('project', 'name code status')
        .populate('file', 'originalName format')
        .sort({ project: 1, segmentIndex: 1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      TranslationUnit.countDocuments(query)
    ]);
    
    return paginatedResponse(res, units, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function getMyTasks(req, res, next) {
  try {
    const {
      page = 1,
      limit = 50,
      projectId,
      status,
      role = 'translator',
      targetLang
    } = req.query;
    
    const query = {};
    
    if (role === 'reviewer') {
      query.assignedReviewer = req.user._id;
      if (status) {
        query.status = status;
      } else {
        query.status = {
          $in: [config.translationUnitStatus.IN_REVIEW]
        };
      }
    } else {
      query.$or = [
        { assignedTranslator: req.user._id },
        { claimedBy: req.user._id }
      ];
      if (status) {
        query.status = status;
      } else {
        query.status = {
          $in: [
            config.translationUnitStatus.ASSIGNED,
            config.translationUnitStatus.IN_PROGRESS,
            config.translationUnitStatus.TRANSLATED,
            config.translationUnitStatus.REJECTED
          ]
        };
      }
    }
    
    if (projectId) query.project = projectId;
    if (targetLang) query['targetLanguage.code'] = targetLang.toUpperCase();
    
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    
    const [units, total] = await Promise.all([
      TranslationUnit.find(query)
        .populate('project', 'name code status deadline')
        .populate('file', 'originalName format')
        .populate('assignedTranslator', 'username realName')
        .populate('assignedReviewer', 'username realName')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      TranslationUnit.countDocuments(query)
    ]);
    
    return paginatedResponse(res, units, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function getUnitById(req, res, next) {
  try {
    const unit = await TranslationUnit.findById(req.params.id)
      .populate('project', 'name code status projectManager client')
      .populate('file', 'originalName format storagePath')
      .populate('assignedTranslator', 'username realName')
      .populate('assignedReviewer', 'username realName')
      .populate('translatedBy', 'username realName')
      .populate('reviewedBy', 'username realName')
      .populate('termMatches.term', 'sourceTerm translations definition usageNote')
      .populate('tmMatches.memory', 'sourceText targetText quality');
    
    if (!unit) {
      throw new NotFoundError('翻译单元不存在');
    }
    
    if (!canAccessUnit(req.user, unit)) {
      const isAssigned = 
        (unit.assignedTranslator && unit.assignedTranslator._id.toString() === req.user._id.toString()) ||
        (unit.assignedReviewer && unit.assignedReviewer._id.toString() === req.user._id.toString()) ||
        (unit.claimedBy && unit.claimedBy.toString() === req.user._id.toString());
      
      if (!isAssigned) {
        throw new ForbiddenError('无权访问此翻译单元');
      }
    }
    
    return successResponse(res, unit, '获取成功');
  } catch (err) {
    next(err);
  }
}

async function assignUnits(req, res, next) {
  try {
    const { error, value } = assignSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const { unitIds, translatorId, reviewerId } = value;
    
    if (!translatorId && !reviewerId) {
      throw new ValidationError('请至少指定译员或审校');
    }
    
    const units = await TranslationUnit.find({ _id: { $in: unitIds } })
      .populate('project', 'name code projectManager');
    
    if (units.length === 0) {
      throw new NotFoundError('未找到指定的翻译单元');
    }
    
    const canAssign = req.user.role === config.roles.ADMIN || units.every(u => 
      u.project && u.project.projectManager && 
      u.project.projectManager.toString() === req.user._id.toString()
    );
    
    if (!canAssign) {
      throw new ForbiddenError('无权分配这些翻译单元');
    }
    
    const updates = {};
    let newTranslatorStatus = null;
    let newReviewerStatus = null;
    
    if (translatorId) {
      const translator = await User.findOne({ 
        _id: translatorId, 
        role: { $in: [config.roles.TRANSLATOR, config.roles.ADMIN, config.roles.PROJECT_MANAGER] },
        status: 'active'
      });
      if (!translator) {
        throw new ValidationError('指定的译员不存在或无效');
      }
      updates.assignedTranslator = translatorId;
      updates.claimedBy = null;
      newTranslatorStatus = config.translationUnitStatus.ASSIGNED;
    }
    
    if (reviewerId) {
      const reviewer = await User.findOne({ 
        _id: reviewerId, 
        role: { $in: [config.roles.REVIEWER, config.roles.ADMIN, config.roles.PROJECT_MANAGER] },
        status: 'active'
      });
      if (!reviewer) {
        throw new ValidationError('指定的审校不存在或无效');
      }
      updates.assignedReviewer = reviewerId;
    }
    
    const bulkOps = unitIds.map(id => {
      const unit = units.find(u => u._id.toString() === id);
      const status = unit.status;
      
      let finalStatus = status;
      if (newTranslatorStatus && 
          (status === config.translationUnitStatus.PENDING || 
           status === config.translationUnitStatus.ASSIGNED ||
           status === config.translationUnitStatus.IN_PROGRESS ||
           status === config.translationUnitStatus.REJECTED)) {
        finalStatus = newTranslatorStatus;
      }
      
      return {
        updateOne: {
          filter: { _id: id },
          update: { ...updates, status: finalStatus }
        }
      };
    });
    
    await TranslationUnit.bulkWrite(bulkOps);
    
    logger.info(`Assigned ${unitIds.length} units by ${req.user.username}`);
    
    return successResponse(res, { assignedCount: unitIds.length }, '分配成功');
  } catch (err) {
    next(err);
  }
}

async function claimUnits(req, res, next) {
  try {
    const { error, value } = claimSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const { unitIds } = value;
    
    if (req.user.role !== config.roles.TRANSLATOR && 
        req.user.role !== config.roles.ADMIN && 
        req.user.role !== config.roles.PROJECT_MANAGER) {
      throw new ForbiddenError('只有译员可以认领任务');
    }
    
    const units = await TranslationUnit.find({
      _id: { $in: unitIds },
      status: config.translationUnitStatus.PENDING,
      claimedBy: null,
      assignedTranslator: null
    });
    
    if (units.length === 0) {
      throw new ValidationError('没有可认领的翻译单元');
    }
    
    const userLangs = req.user.languages.map(l => l.code.toUpperCase());
    
    const validUnits = userLangs.length > 0
      ? units.filter(u => userLangs.includes(u.targetLanguage.code))
      : units;
    
    if (validUnits.length === 0) {
      throw new ForbiddenError('这些翻译单元的目标语言不在您的语言能力范围内');
    }
    
    const validIds = validUnits.map(u => u._id);
    
    await TranslationUnit.updateMany(
      { _id: { $in: validIds } },
      {
        $set: {
          claimedBy: req.user._id,
          assignedTranslator: req.user._id,
          claimedAt: new Date(),
          status: config.translationUnitStatus.IN_PROGRESS
        }
      }
    );
    
    logger.info(`Claimed ${validIds.length} units by ${req.user.username}`);
    
    return successResponse(res, { claimedCount: validIds.length }, '认领成功');
  } catch (err) {
    next(err);
  }
}

async function unclaimUnit(req, res, next) {
  try {
    const unit = await TranslationUnit.findById(req.params.id);
    
    if (!unit) {
      throw new NotFoundError('翻译单元不存在');
    }
    
    const isClaimer = unit.claimedBy && unit.claimedBy.toString() === req.user._id.toString();
    const isAssigned = unit.assignedTranslator && unit.assignedTranslator.toString() === req.user._id.toString();
    const isAdmin = req.user.role === config.roles.ADMIN;
    const isManager = unit.project && unit.project.projectManager && 
                      unit.project.projectManager.toString() === req.user._id.toString();
    
    if (!isClaimer && !isAssigned && !isAdmin && !isManager) {
      throw new ForbiddenError('无权放弃此任务');
    }
    
    if (unit.status === config.translationUnitStatus.TRANSLATED ||
        unit.status === config.translationUnitStatus.IN_REVIEW ||
        unit.status === config.translationUnitStatus.REVIEWED ||
        unit.status === config.translationUnitStatus.APPROVED) {
      throw new ValidationError('此翻译单元已进入审核流程，无法放弃');
    }
    
    await TranslationUnit.findByIdAndUpdate(req.params.id, {
      $unset: { claimedBy: '', claimedAt: '' },
      $set: { status: config.translationUnitStatus.PENDING }
    });
    
    logger.info(`Unit ${req.params.id} unclaimed by ${req.user.username}`);
    
    return successResponse(res, null, '放弃成功');
  } catch (err) {
    next(err);
  }
}

async function submitTranslation(req, res, next) {
  try {
    const { error, value } = submitTranslationSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const { targetText, comment } = value;
    
    const unit = await TranslationUnit.findById(req.params.id)
      .populate('project', 'name code projectManager useGlossary useTranslationMemory tmMatchThreshold');
    
    if (!unit) {
      throw new NotFoundError('翻译单元不存在');
    }
    
    const canSubmit = 
      (unit.assignedTranslator && unit.assignedTranslator.toString() === req.user._id.toString()) ||
      (unit.claimedBy && unit.claimedBy.toString() === req.user._id.toString()) ||
      req.user.role === config.roles.ADMIN ||
      (unit.project && unit.project.projectManager && 
       unit.project.projectManager.toString() === req.user._id.toString());
    
    if (!canSubmit) {
      throw new ForbiddenError('无权提交此翻译单元');
    }
    
    if (unit.status === config.translationUnitStatus.APPROVED) {
      throw new ValidationError('此翻译单元已终审通过，不能再修改');
    }
    
    const revision = {
      translation: targetText,
      modifiedBy: req.user._id,
      modifiedAt: new Date(),
      changeType: unit.revisions.length === 0 ? 'translation' : 'correction',
      comment: comment || ''
    };
    
    let termMatches = [];
    if (unit.project && unit.project.useGlossary) {
      termMatches = await matchTermsInText(
        unit.sourceText, 
        unit.sourceLanguage.code, 
        unit.project._id,
        unit.targetLanguage.code
      );
    }
    
    let tmMatches = [];
    if (unit.project && unit.project.useTranslationMemory) {
      tmMatches = await findSimilarMatches(
        unit.sourceText,
        unit.sourceLanguage.code,
        unit.targetLanguage.code,
        unit.project._id,
        unit.project.tmMatchThreshold,
        5
      );
    }
    
    const termIssues = targetText && unit.project && unit.project.useGlossary && termMatches.length > 0
      ? checkTermCompliance(targetText, termMatches, unit.targetLanguage.code)
      : [];
    
    unit.targetText = targetText;
    unit.translatedBy = req.user._id;
    unit.translatedAt = new Date();
    unit.status = config.translationUnitStatus.IN_REVIEW;
    unit.termMatches = termMatches;
    unit.tmMatches = tmMatches;
    unit.revisions.push(revision);
    
    await unit.save();
    
    await updateProjectProgress(unit.project._id, unit.targetLanguage.code);
    
    logger.info(`Translation submitted for unit ${unit._id} by ${req.user.username}`);
    
    return successResponse(res, {
      unit,
      termIssues,
      tmSuggestions: tmMatches
    }, '提交成功，已进入审校流程');
  } catch (err) {
    next(err);
  }
}

async function startEditing(req, res, next) {
  try {
    const unit = await TranslationUnit.findById(req.params.id);
    
    if (!unit) {
      throw new NotFoundError('翻译单元不存在');
    }
    
    const canEdit = 
      (unit.assignedTranslator && unit.assignedTranslator.toString() === req.user._id.toString()) ||
      (unit.claimedBy && unit.claimedBy.toString() === req.user._id.toString());
    
    if (!canEdit) {
      throw new ForbiddenError('无权编辑此翻译单元');
    }
    
    if (unit.status !== config.translationUnitStatus.ASSIGNED &&
        unit.status !== config.translationUnitStatus.REJECTED) {
      throw new ValidationError('此翻译单元状态不允许开始编辑');
    }
    
    let termMatches = [];
    let tmSuggestion = null;
    let tmMatches = [];
    
    const project = await Project.findById(unit.project);
    
    if (project && project.useGlossary) {
      termMatches = await matchTermsInText(
        unit.sourceText,
        unit.sourceLanguage.code,
        project._id,
        unit.targetLanguage.code
      );
    }
    
    if (project && project.useTranslationMemory) {
      tmSuggestion = await getBestMatch(
        unit.sourceText,
        unit.sourceLanguage.code,
        unit.targetLanguage.code,
        project._id,
        project.tmMatchThreshold
      );
      
      tmMatches = await findSimilarMatches(
        unit.sourceText,
        unit.sourceLanguage.code,
        unit.targetLanguage.code,
        project._id,
        project.tmMatchThreshold,
        5
      );
    }
    
    unit.status = config.translationUnitStatus.IN_PROGRESS;
    unit.termMatches = termMatches;
    unit.tmMatches = tmMatches;
    await unit.save();
    
    return successResponse(res, {
      unit,
      termMatches,
      tmSuggestion,
      tmMatches
    }, '开始编辑');
  } catch (err) {
    next(err);
  }
}

async function reviewUnit(req, res, next) {
  try {
    const { error, value } = reviewSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const { action, targetText, comment } = value;
    
    const unit = await TranslationUnit.findById(req.params.id)
      .populate('project', 'name code projectManager domain');
    
    if (!unit) {
      throw new NotFoundError('翻译单元不存在');
    }
    
    const canReview = 
      (unit.assignedReviewer && unit.assignedReviewer.toString() === req.user._id.toString()) ||
      req.user.role === config.roles.ADMIN ||
      (unit.project && unit.project.projectManager && 
       unit.project.projectManager.toString() === req.user._id.toString());
    
    if (!canReview) {
      throw new ForbiddenError('无权审核此翻译单元');
    }
    
    if (unit.status !== config.translationUnitStatus.IN_REVIEW) {
      throw new ValidationError('此翻译单元不在审核状态');
    }
    
    const revision = {
      translation: targetText || unit.targetText,
      modifiedBy: req.user._id,
      modifiedAt: new Date(),
      changeType: 'review',
      comment: comment || ''
    };
    
    if (action === 'approve') {
      unit.targetText = targetText || unit.targetText;
      unit.reviewedBy = req.user._id;
      unit.reviewedAt = new Date();
      unit.reviewComment = comment || '';
      unit.status = config.translationUnitStatus.APPROVED;
      unit.qualityScore = calculateQualityScore(unit);
      unit.revisions.push(revision);
      
      await unit.save();
      
      try {
        await addToMemory(
          unit.sourceText,
          unit.targetText,
          unit.sourceLanguage.code,
          unit.targetLanguage.code,
          unit.project._id,
          unit._id,
          unit.translatedBy,
          req.user._id,
          unit.project.domain
        );
      } catch (tmErr) {
        logger.warn('Failed to add to TM:', tmErr);
      }
      
      await updateProjectProgress(unit.project._id, unit.targetLanguage.code);
      await updateTranslatorStats(unit.translatedBy, unit, 'approved');
      
      logger.info(`Unit ${unit._id} approved by ${req.user.username}`);
      
      return successResponse(res, unit, '审核通过');
      
    } else {
      unit.rejectionCount = (unit.rejectionCount || 0) + 1;
      unit.reviewComment = comment;
      unit.status = config.translationUnitStatus.REJECTED;
      
      if (targetText && targetText !== unit.targetText) {
        unit.targetText = targetText;
      }
      
      unit.revisions.push(revision);
      await unit.save();
      
      await updateTranslatorStats(unit.translatedBy, unit, 'rejected');
      
      logger.info(`Unit ${unit._id} rejected by ${req.user.username}`);
      
      return successResponse(res, unit, '已打回修改');
    }
  } catch (err) {
    next(err);
  }
}

async function listUnits(req, res, next) {
  try {
    const {
      page = 1,
      limit = 100,
      projectId,
      fileId,
      targetLang,
      sourceLang,
      status,
      translatorId,
      reviewerId,
      search
    } = req.query;
    
    const query = {};
    
    if (projectId) query.project = projectId;
    if (fileId) query.file = fileId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['targetLanguage.code'] = targetLang.toUpperCase();
    if (status) query.status = status;
    if (translatorId) query.assignedTranslator = translatorId;
    if (reviewerId) query.assignedReviewer = reviewerId;
    
    if (search) {
      query.$or = [
        { sourceText: { $regex: search, $options: 'i' } },
        { targetText: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (req.user.role === config.roles.CLIENT) {
      const projects = await Project.find({ client: req.user._id }, '_id');
      const projectIds = projects.map(p => p._id);
      query.project = { $in: projectIds };
    } else if (req.user.role === config.roles.TRANSLATOR) {
      const myUnitsQuery = {
        $or: [
          { assignedTranslator: req.user._id },
          { claimedBy: req.user._id }
        ]
      };
      
      if (projectId || fileId) {
        Object.assign(query, myUnitsQuery);
      } else {
        query.$or = myUnitsQuery.$or;
      }
    }
    
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    
    const [units, total] = await Promise.all([
      TranslationUnit.find(query)
        .populate('project', 'name code')
        .populate('file', 'originalName')
        .populate('assignedTranslator', 'username realName')
        .populate('assignedReviewer', 'username realName')
        .sort({ project: 1, 'targetLanguage.code': 1, segmentIndex: 1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      TranslationUnit.countDocuments(query)
    ]);
    
    return paginatedResponse(res, units, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function updateProjectProgress(projectId, targetLangCode) {
  try {
    const project = await Project.findById(projectId);
    if (!project) return;
    
    const langCode = targetLangCode.toUpperCase();
    
    const langIndex = project.targetLanguages.findIndex(l => l.code.toUpperCase() === langCode);
    if (langIndex === -1) return;
    
    const [approved, total] = await Promise.all([
      TranslationUnit.countDocuments({
        project: projectId,
        'targetLanguage.code': langCode,
        status: config.translationUnitStatus.APPROVED
      }),
      TranslationUnit.countDocuments({
        project: projectId,
        'targetLanguage.code': langCode
      })
    ]);
    
    project.targetLanguages[langIndex].completedUnits = approved;
    project.targetLanguages[langIndex].totalUnits = total;
    project.targetLanguages[langIndex].progress = total > 0 ? Math.round((approved / total) * 100) : 0;
    
    await project.save();
  } catch (error) {
    logger.error('Error updating project progress:', error);
  }
}

async function updateTranslatorStats(translatorId, unit, action) {
  try {
    if (!translatorId) return;
    
    const { TranslatorMonthlyStat } = require('../models/Statistics');
    
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    
    let stat = await TranslatorMonthlyStat.findOne({
      translator: translatorId,
      year,
      month,
      project: unit.project._id,
      'languagePair.source': unit.sourceLanguage.code,
      'languagePair.target': unit.targetLanguage.code
    });
    
    if (!stat) {
      stat = new TranslatorMonthlyStat({
        translator: translatorId,
        project: unit.project._id,
        languagePair: {
          source: unit.sourceLanguage.code,
          target: unit.targetLanguage.code
        },
        year,
        month
      });
    }
    
    if (action === 'approved') {
      stat.passedReview = (stat.passedReview || 0) + 1;
      stat.totalWords = (stat.totalWords || 0) + (unit.wordCount || 0);
    } else if (action === 'rejected') {
      stat.rejectedReview = (stat.rejectedReview || 0) + 1;
    }
    
    const totalReviewed = (stat.passedReview || 0) + (stat.rejectedReview || 0);
    stat.reviewPassRate = totalReviewed > 0 
      ? Math.round(((stat.passedReview || 0) / totalReviewed) * 100) 
      : 0;
    
    await stat.save();
  } catch (error) {
    logger.warn('Error updating translator stats:', error);
  }
}

function calculateQualityScore(unit) {
  let score = 100;
  
  if (unit.rejectionCount > 0) {
    score -= unit.rejectionCount * 10;
  }
  
  if (unit.termMatches && unit.termMatches.some(t => t.forbidden)) {
    score -= 5;
  }
  
  const wc = unit.sourceText ? unit.sourceText.trim().split(/\s+/).filter(w => w).length : 0;
  if (wc > 0 && unit.targetText) {
    const targetWc = unit.targetText.trim().split(/\s+/).filter(w => w).length;
    const ratio = targetWc / wc;
    if (ratio < 0.5 || ratio > 2) {
      score -= 10;
    }
  }
  
  return Math.max(0, Math.min(100, score));
}

module.exports = {
  getTaskPool,
  getMyTasks,
  getUnitById,
  assignUnits,
  claimUnits,
  unclaimUnit,
  submitTranslation,
  startEditing,
  reviewUnit,
  listUnits
};
