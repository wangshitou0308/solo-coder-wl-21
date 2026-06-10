const Joi = require('joi');
const XLSX = require('xlsx');
const TranslationMemory = require('../models/TranslationMemory');
const Project = require('../models/Project');
const config = require('../config');
const {
  successResponse,
  paginatedResponse,
  ValidationError,
  NotFoundError,
  ForbiddenError
} = require('../utils/errors');
const logger = require('../utils/logger');
const {
  findSimilarMatches,
  findExactMatch,
  addToMemory,
  invalidateTMCache
} = require('../services/translationMemoryService');

const createEntrySchema = Joi.object({
  scope: Joi.string().valid('global', 'project').required(),
  project: Joi.string().when('scope', { is: 'project', then: Joi.required() }),
  sourceLanguage: Joi.object({
    code: Joi.string().uppercase().max(10).required(),
    name: Joi.string().required()
  }).required(),
  targetLanguage: Joi.object({
    code: Joi.string().uppercase().max(10).required(),
    name: Joi.string().required()
  }).required(),
  sourceText: Joi.string().min(1).required(),
  targetText: Joi.string().min(1).required(),
  domain: Joi.string().optional(),
  quality: Joi.number().min(0).max(100).optional(),
  isVerified: Joi.boolean().optional()
});

const updateEntrySchema = Joi.object({
  targetText: Joi.string().min(1).optional(),
  domain: Joi.string().optional(),
  quality: Joi.number().min(0).max(100).optional(),
  isVerified: Joi.boolean().optional()
});

const matchQuerySchema = Joi.object({
  sourceText: Joi.string().min(1).required(),
  sourceLang: Joi.string().required(),
  targetLang: Joi.string().required(),
  projectId: Joi.string().optional(),
  threshold: Joi.number().min(0).max(1).optional(),
  limit: Joi.number().integer().min(1).max(50).optional()
});

async function createEntry(req, res, next) {
  try {
    const { error, value } = createEntrySchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }

    let project = null;
    if (value.scope === 'project') {
      project = await Project.findById(value.project);
      if (!project) {
        throw new NotFoundError('项目不存在');
      }
    }

    const canCreate = req.user.role === config.roles.ADMIN ||
      (value.scope === 'project' &&
        project &&
        project.projectManager.toString() === req.user._id.toString());
    if (!canCreate) {
      throw new ForbiddenError('无权添加翻译记忆');
    }

    const entry = await addToMemory(
      value.sourceText,
      value.targetText,
      value.sourceLanguage.code,
      value.targetLanguage.code,
      value.scope === 'project' ? value.project : null,
      null,
      req.user._id,
      null,
      value.domain
    );

    if (value.quality !== undefined && entry) {
      entry.quality = value.quality;
      await entry.save();
    }
    if (value.isVerified !== undefined && entry) {
      entry.isVerified = value.isVerified;
      await entry.save();
    }

    logger.info(`TM entry created by ${req.user.username}`);

    return successResponse(res, entry, '创建成功', 201);
  } catch (err) {
    next(err);
  }
}

async function listEntries(req, res, next) {
  try {
    const {
      page = 1,
      limit = 50,
      scope,
      projectId,
      sourceLang,
      targetLang,
      domain,
      search,
      minQuality,
      verified
    } = req.query;

    const query = {};

    if (scope) query.scope = scope;
    if (projectId) query.project = projectId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['targetLanguage.code'] = targetLang.toUpperCase();
    if (domain) query.domain = domain;
    if (minQuality) query.quality = { $gte: parseInt(minQuality) };
    if (verified !== undefined) query.isVerified = verified === 'true';

    if (search) {
      query.$or = [
        { sourceText: { $regex: search, $options: 'i' } },
        { targetText: { $regex: search, $options: 'i' } }
      ];
    }

    if (req.user.role === config.roles.CLIENT) {
      const projects = await Project.find({ client: req.user._id }, '_id');
      const projectIds = projects.map(p => p._id);
      query.$or = [
        { scope: 'global' },
        ...(projectIds.length > 0 ? [{ scope: 'project', project: { $in: projectIds } }] : [])
      ];
    } else if (req.user.role === config.roles.TRANSLATOR || req.user.role === config.roles.REVIEWER) {
      const projects = await Project.find({
        $or: [
          { assignedTranslators: req.user._id },
          { assignedReviewers: req.user._id },
          { projectManager: req.user._id }
        ]
      }, '_id');
      const projectIds = projects.map(p => p._id);
      query.$or = [
        { scope: 'global' },
        ...(projectIds.length > 0 ? [{ scope: 'project', project: { $in: projectIds } }] : [])
      ];
    }

    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;

    const [entries, total] = await Promise.all([
      TranslationMemory.find(query)
        .populate('project', 'name code')
        .populate('createdBy', 'username realName')
        .sort({ usageCount: -1, updatedAt: -1 })
        .skip(skip)
        .limit(limitNum),
      TranslationMemory.countDocuments(query)
    ]);

    return paginatedResponse(res, entries, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function getEntry(req, res, next) {
  try {
    const entry = await TranslationMemory.findById(req.params.id)
      .populate('project', 'name code')
      .populate('createdBy', 'username realName')
      .populate('reviewedBy', 'username realName');

    if (!entry) {
      throw new NotFoundError('翻译记忆不存在');
    }

    return successResponse(res, entry, '获取成功');
  } catch (err) {
    next(err);
  }
}

async function updateEntry(req, res, next) {
  try {
    const { error, value } = updateEntrySchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }

    const entry = await TranslationMemory.findById(req.params.id);
    if (!entry) {
      throw new NotFoundError('翻译记忆不存在');
    }

    let canUpdate = req.user.role === config.roles.ADMIN;
    if (!canUpdate && entry.scope === 'project' && entry.project) {
      const project = await Project.findById(entry.project);
      canUpdate = project && project.projectManager.toString() === req.user._id.toString();
    }
    if (!canUpdate) {
      throw new ForbiddenError('无权修改此翻译记忆');
    }

    entry.set(value);
    await entry.save();

    await invalidateTMCache(
      entry.sourceLanguage.code,
      entry.targetLanguage.code,
      entry.scope === 'project' ? entry.project : null
    );

    logger.info(`TM entry ${entry._id} updated by ${req.user.username}`);

    return successResponse(res, entry, '更新成功');
  } catch (err) {
    next(err);
  }
}

async function deleteEntry(req, res, next) {
  try {
    const entry = await TranslationMemory.findById(req.params.id);
    if (!entry) {
      throw new NotFoundError('翻译记忆不存在');
    }

    let canDelete = req.user.role === config.roles.ADMIN;
    if (!canDelete && entry.scope === 'project' && entry.project) {
      const project = await Project.findById(entry.project);
      canDelete = project && project.projectManager.toString() === req.user._id.toString();
    }
    if (!canDelete) {
      throw new ForbiddenError('无权删除此翻译记忆');
    }

    await invalidateTMCache(
      entry.sourceLanguage.code,
      entry.targetLanguage.code,
      entry.scope === 'project' ? entry.project : null
    );

    await TranslationMemory.findByIdAndDelete(req.params.id);

    logger.warn(`TM entry ${entry._id} deleted by ${req.user.username}`);

    return successResponse(res, null, '删除成功');
  } catch (err) {
    next(err);
  }
}

async function match(req, res, next) {
  try {
    const { error, value } = matchQuerySchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }

    const { sourceText, sourceLang, targetLang, projectId, threshold, limit = 5 } = value;

    const exact = await findExactMatch(sourceText, sourceLang, targetLang, projectId);
    if (exact) {
      return successResponse(res, {
        exactMatch: exact,
        similarMatches: [exact],
        matchCount: 1,
        matchType: 'exact'
      }, '匹配完成');
    }

    const similar = await findSimilarMatches(
      sourceText,
      sourceLang,
      targetLang,
      projectId,
      threshold,
      limit
    );

    return successResponse(res, {
      exactMatch: null,
      similarMatches: similar,
      matchCount: similar.length,
      matchType: similar.length > 0 ? 'fuzzy' : 'none',
      bestMatch: similar[0] || null
    }, '匹配完成');
  } catch (err) {
    next(err);
  }
}

async function batchImport(req, res, next) {
  try {
    if (!req.file) {
      throw new ValidationError('请上传Excel文件');
    }

    const { scope = 'global', project = null } = req.body;

    const workbook = XLSX.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet);

    const results = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] };

    for (let i = 0; i < rows.length; i++) {
      try {
        const row = rows[i];
        if (!row['源文本'] || !row['译文']) {
          throw new Error('缺少源文本或译文');
        }

        const sourceLangStr = row['源语言'] || 'EN';
        const targetLangStr = row['目标语言'] || 'ZH';
        const sourceLangMatch = sourceLangStr.match(/\(([A-Za-z]{2,10})\)/);
        const targetLangMatch = targetLangStr.match(/\(([A-Za-z]{2,10})\)/);

        const sourceLangCode = sourceLangMatch ? sourceLangMatch[1].toUpperCase() : sourceLangStr.toUpperCase();
        const targetLangCode = targetLangMatch ? targetLangMatch[1].toUpperCase() : targetLangStr.toUpperCase();
        const sourceLangName = sourceLangStr.replace(/\s*\([^)]*\)/, '').trim() || sourceLangCode;
        const targetLangName = targetLangStr.replace(/\s*\([^)]*\)/, '').trim() || targetLangCode;

        const entry = await addToMemory(
          row['源文本'],
          row['译文'],
          sourceLangCode,
          targetLangCode,
          scope === 'project' ? project : null,
          null,
          req.user._id,
          null,
          row['领域']
        );

        if (entry) {
          if (entry.usageCount === 1) {
            results.created++;
          } else {
            results.updated++;
          }
        } else {
          results.skipped++;
        }
      } catch (err) {
        results.failed++;
        results.errors.push({ row: i + 2, error: err.message });
      }
    }

    logger.info(`Import TM entries: ${results.created} created, ${results.updated} updated by ${req.user.username}`);

    return successResponse(res, results, '导入完成');
  } catch (err) {
    next(err);
  }
}

async function exportToExcel(req, res, next) {
  try {
    const { scope, projectId, sourceLang, targetLang, domain } = req.query;

    const query = {};
    if (scope) query.scope = scope;
    if (projectId) query.project = projectId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['targetLanguage.code'] = targetLang.toUpperCase();
    if (domain) query.domain = domain;

    const entries = await TranslationMemory.find(query).sort({ usageCount: -1 }).lean();

    const rows = entries.map(entry => ({
      '源文本': entry.sourceText,
      '源语言': `${entry.sourceLanguage.name} (${entry.sourceLanguage.code})`,
      '译文': entry.targetText,
      '目标语言': `${entry.targetLanguage.name} (${entry.targetLanguage.code})`,
      '领域': entry.domain || '',
      '使用次数': entry.usageCount || 0,
      '质量评分': entry.quality || 100,
      '是否验证': entry.isVerified ? '是' : '否',
      '作用域': entry.scope === 'global' ? '全局' : '项目',
      '创建时间': entry.createdAt ? entry.createdAt.toISOString().slice(0, 19).replace('T', ' ') : ''
    }));

    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(workbook, worksheet, '翻译记忆库');

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=tm_export_${timestamp}.xlsx`);

    return res.send(buffer);
  } catch (err) {
    next(err);
  }
}

async function getStatistics(req, res, next) {
  try {
    const { projectId, sourceLang, targetLang } = req.query;

    const query = {};
    if (projectId) query.project = projectId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['targetLanguage.code'] = targetLang.toUpperCase();

    const [totalEntries, verifiedEntries, globalEntries, projectEntries] = await Promise.all([
      TranslationMemory.countDocuments(query),
      TranslationMemory.countDocuments({ ...query, isVerified: true }),
      TranslationMemory.countDocuments({ ...query, scope: 'global' }),
      projectId ? TranslationMemory.countDocuments({ ...query, scope: 'project' }) : Promise.resolve(0)
    ]);

    const totalUsageResult = await TranslationMemory.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalUsage: { $sum: '$usageCount' },
          avgQuality: { $avg: '$quality' }
        }
      }
    ]);

    const languagePairs = await TranslationMemory.aggregate([
      { $match: query },
      {
        $group: {
          _id: {
            source: '$sourceLanguage.code',
            target: '$targetLanguage.code'
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    return successResponse(res, {
      totalEntries,
      verifiedEntries,
      globalEntries,
      projectEntries,
      totalUsage: totalUsageResult[0]?.totalUsage || 0,
      avgQuality: Math.round(totalUsageResult[0]?.avgQuality || 0),
      topLanguagePairs: languagePairs.map(p => ({
        source: p._id.source,
        target: p._id.target,
        count: p.count
      }))
    }, '统计获取成功');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createEntry,
  listEntries,
  getEntry,
  updateEntry,
  deleteEntry,
  match,
  batchImport,
  exportToExcel,
  getStatistics
};
