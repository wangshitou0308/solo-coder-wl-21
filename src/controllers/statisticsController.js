const Joi = require('joi');
const mongoose = require('mongoose');
const { TranslatorMonthlyStat, ProjectDailyProgress } = require('../models/Statistics');
const TranslationUnit = require('../models/TranslationUnit');
const Project = require('../models/Project');
const User = require('../models/User');
const config = require('../config');
const {
  successResponse,
  ValidationError,
  NotFoundError,
  ForbiddenError
} = require('../utils/errors');
const logger = require('../utils/logger');

async function getTranslatorMonthlyStats(req, res, next) {
  try {
    const {
      translatorId,
      year,
      month,
      projectId,
      page = 1,
      limit = 50
    } = req.query;

    const query = {};

    if (translatorId) query.translator = translatorId;
    if (year) query.year = parseInt(year);
    if (month) query.month = parseInt(month);
    if (projectId) query.project = projectId;

    if (req.user.role === config.roles.TRANSLATOR) {
      query.translator = req.user._id;
    }

    if (req.user.role === config.roles.CLIENT) {
      const projects = await Project.find({ client: req.user._id }, '_id');
      query.project = { $in: projects.map(p => p._id) };
    }

    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;

    const [stats, total] = await Promise.all([
      TranslatorMonthlyStat.find(query)
        .populate('translator', 'username realName avatar')
        .populate('project', 'name code')
        .sort({ year: -1, month: -1, totalWords: -1 })
        .skip(skip)
        .limit(limitNum),
      TranslatorMonthlyStat.countDocuments(query)
    ]);

    return res.status(200).json({
      success: true,
      message: '获取成功',
      data: {
        items: stats,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum)
        }
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getTranslatorRanking(req, res, next) {
  try {
    const { year, month, projectId, limit = 20, metric = 'reviewPassRate' } = req.query;

    const query = {};
    if (year) query.year = parseInt(year);
    if (month) query.month = parseInt(month);
    if (projectId) query.project = projectId;

    if (req.user.role === config.roles.CLIENT) {
      const projects = await Project.find({ client: req.user._id }, '_id');
      query.project = { $in: projects.map(p => p._id) };
    }

    const validMetrics = ['reviewPassRate', 'totalWords', 'totalUnits', 'qualityScore', 'overdueRate', 'averageModificationRate'];
    const sortMetric = validMetrics.includes(metric) ? metric : 'reviewPassRate';

    const limitNum = Math.min(parseInt(limit, 10), 100);

    const aggregatedStats = await TranslatorMonthlyStat.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$translator',
          totalWords: { $sum: '$totalWords' },
          totalUnits: { $sum: '$totalUnits' },
          passedReview: { $sum: '$passedReview' },
          rejectedReview: { $sum: '$rejectedReview' },
          totalModifications: { $sum: '$totalModifications' },
          totalSegmentsReviewed: { $sum: '$totalSegmentsReviewed' },
          overdueUnits: { $sum: '$overdueUnits' },
          qualityScores: { $push: '$averageQualityScore' }
        }
      },
      {
        $addFields: {
          totalReviewed: { $add: ['$passedReview', '$rejectedReview'] },
          reviewPassRate: {
            $cond: [
              { $gt: [{ $add: ['$passedReview', '$rejectedReview'] }, 0] },
              { $multiply: [{ $divide: ['$passedReview', { $add: ['$passedReview', '$rejectedReview'] }] }, 100] },
              100
            ]
          },
          averageModificationRate: {
            $cond: [
              { $gt: ['$totalSegmentsReviewed', 0] },
              { $multiply: [{ $divide: ['$totalModifications', '$totalSegmentsReviewed'] }, 100] },
              0
            ]
          },
          overdueRate: {
            $cond: [
              { $gt: ['$totalUnits', 0] },
              { $multiply: [{ $divide: ['$overdueUnits', '$totalUnits'] }, 100] },
              0
            ]
          },
          averageQualityScore: {
            $cond: [
              { $gt: [{ $size: '$qualityScores' }, 0] },
              { $divide: [{ $reduce: { input: '$qualityScores', initialValue: 0, in: { $add: ['$$value', '$$this'] } } }, { $size: '$qualityScores' }] },
              0
            ]
          }
        }
      },
      { $match: { totalReviewed: { $gt: 0 } } },
      { $sort: { [sortMetric]: sortMetric === 'overdueRate' || sortMetric === 'averageModificationRate' ? 1 : -1 } },
      { $limit: limitNum }
    ]);

    const translatorIds = aggregatedStats.map(s => s._id);
    const translators = await User.find({ _id: { $in: translatorIds } }, 'username realName avatar languages specialization');
    const translatorMap = new Map(translators.map(t => [t._id.toString(), t]));

    const ranking = aggregatedStats.map((stat, index) => {
      const translatorId = stat._id.toString();
      const translator = translatorMap.get(translatorId) || null;

      let qualityScore = stat.averageQualityScore;
      qualityScore += stat.reviewPassRate * 0.4;
      qualityScore += (100 - stat.averageModificationRate) * 0.2;
      qualityScore += (100 - stat.overdueRate) * 0.1;
      qualityScore = Math.min(100, qualityScore / 2);

      return {
        rank: index + 1,
        translator,
        translatorId,
        totalWords: stat.totalWords,
        totalUnits: stat.totalUnits,
        passedReview: stat.passedReview,
        rejectedReview: stat.rejectedReview,
        reviewPassRate: Math.round(stat.reviewPassRate * 10) / 10,
        averageModificationRate: Math.round(stat.averageModificationRate * 10) / 10,
        overdueRate: Math.round(stat.overdueRate * 10) / 10,
        averageQualityScore: Math.round(qualityScore * 10) / 10
      };
    });

    return successResponse(res, {
      ranking,
      totalCount: ranking.length,
      metric: sortMetric,
      period: year && month ? `${year}年${month}月` : (year ? `${year}年` : '全部')
    }, '获取排行成功');
  } catch (err) {
    next(err);
  }
}

async function getProjectProgress(req, res, next) {
  try {
    const { projectId } = req.params;

    const project = await Project.findById(projectId);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }

    const canView = req.user.role === config.roles.ADMIN ||
      project.projectManager.toString() === req.user._id.toString() ||
      project.client.toString() === req.user._id.toString() ||
      (project.assignedTranslators || []).some(t => t.toString() === req.user._id.toString()) ||
      (project.assignedReviewers || []).some(r => r.toString() === req.user._id.toString());

    if (!canView) {
      throw new ForbiddenError('无权查看此项目统计');
    }

    const targetLanguages = project.targetLanguages.map(tl => tl.code.toUpperCase());

    const langStats = {};

    for (const langCode of targetLanguages) {
      const statusCounts = await TranslationUnit.aggregate([
        {
          $match: {
            project: mongoose.Types.ObjectId(projectId),
            'targetLanguage.code': langCode
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            words: { $sum: '$wordCount' }
          }
        }
      ]);

      const statusMap = {};
      let totalUnits = 0;
      let totalWords = 0;
      statusCounts.forEach(s => {
        statusMap[s._id] = { count: s.count, words: s.words };
        totalUnits += s.count;
        totalWords += s.words;
      });

      const approvedCount = statusMap[config.translationUnitStatus.APPROVED]?.count || 0;
      const approvedWords = statusMap[config.translationUnitStatus.APPROVED]?.words || 0;

      const targetLangConfig = project.targetLanguages.find(tl => tl.code.toUpperCase() === langCode);

      langStats[langCode] = {
        language: {
          code: langCode,
          name: targetLangConfig?.name || langCode
        },
        totalUnits,
        totalWords,
        progress: totalUnits > 0 ? Math.round((approvedCount / totalUnits) * 100) : 0,
        wordProgress: totalWords > 0 ? Math.round((approvedWords / totalWords) * 100) : 0,
        breakdown: {
          pending: statusMap[config.translationUnitStatus.PENDING]?.count || 0,
          assigned: statusMap[config.translationUnitStatus.ASSIGNED]?.count || 0,
          inProgress: statusMap[config.translationUnitStatus.IN_PROGRESS]?.count || 0,
          translated: statusMap[config.translationUnitStatus.TRANSLATED]?.count || 0,
          inReview: statusMap[config.translationUnitStatus.IN_REVIEW]?.count || 0,
          rejected: statusMap[config.translationUnitStatus.REJECTED]?.count || 0,
          approved: approvedCount,
          disputed: statusMap[config.translationUnitStatus.DISPUTED]?.count || 0
        },
        wordBreakdown: {
          pending: statusMap[config.translationUnitStatus.PENDING]?.words || 0,
          inProgress: statusMap[config.translationUnitStatus.IN_PROGRESS]?.words || 0,
          inReview: statusMap[config.translationUnitStatus.IN_REVIEW]?.words || 0,
          approved: approvedWords
        }
      };
    }

    const translatorStats = await TranslationUnit.aggregate([
      { $match: { project: mongoose.Types.ObjectId(projectId) } },
      {
        $group: {
          _id: '$translatedBy',
          translatedUnits: {
            $sum: {
              $cond: [
                { $ne: ['$translatedBy', null] },
                1,
                0
              ]
            }
          },
          approvedUnits: {
            $sum: {
              $cond: [
                { $eq: ['$status', config.translationUnitStatus.APPROVED] },
                1,
                0
              ]
            }
          },
          totalWords: { $sum: '$wordCount' }
        }
      },
      { $match: { _id: { $ne: null } } }
    ]);

    const translatorIds = translatorStats.map(s => s._id).filter(Boolean);
    const translators = await User.find({ _id: { $in: translatorIds } }, 'username realName avatar');
    const translatorMap = new Map(translators.map(t => [t._id.toString(), t]));

    const translatorPerformance = translatorStats.map(stat => {
      const tid = stat._id?.toString();
      return {
        translator: translatorMap.get(tid) || null,
        translatedUnits: stat.translatedUnits,
        approvedUnits: stat.approvedUnits,
        passRate: stat.translatedUnits > 0 ? Math.round((stat.approvedUnits / stat.translatedUnits) * 100) : 0,
        totalWords: stat.totalWords
      };
    }).sort((a, b) => b.translatedUnits - a.translatedUnits);

    return successResponse(res, {
      project: {
        id: project._id,
        name: project.name,
        code: project.code,
        status: project.status,
        sourceLanguage: project.sourceLanguage,
        deadline: project.deadline
      },
      overallProgress: project.progress,
      totalUnits: project.unitCount,
      totalWords: project.wordCount,
      languageProgress: langStats,
      translatorPerformance
    }, '获取项目进度成功');
  } catch (err) {
    next(err);
  }
}

async function getProjectDailyTrend(req, res, next) {
  try {
    const { projectId } = req.params;
    const { days = 30, targetLang } = req.query;

    const project = await Project.findById(projectId);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }

    const daysNum = Math.min(parseInt(days, 10), 90);
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - daysNum);
    startDate.setHours(0, 0, 0, 0);

    const query = {
      project: mongoose.Types.ObjectId(projectId),
      date: { $gte: startDate }
    };

    if (targetLang) {
      query['targetLanguage.code'] = targetLang.toUpperCase();
    }

    const progressData = await ProjectDailyProgress.find(query)
      .sort({ date: 1, 'targetLanguage.code': 1 })
      .lean();

    const dailyOutput = await TranslationUnit.aggregate([
      {
        $match: {
          project: mongoose.Types.ObjectId(projectId),
          translatedAt: { $gte: startDate }
        }
      },
      {
        $group: {
          _id: {
            date: {
              $dateToString: { format: '%Y-%m-%d', date: '$translatedAt' }
            },
            lang: '$targetLanguage.code'
          },
          units: { $sum: 1 },
          words: { $sum: '$wordCount' }
        }
      },
      { $sort: { '_id.date': 1 } }
    ]);

    const dates = [];
    for (let i = 0; i < daysNum; i++) {
      const d = new Date(startDate);
      d.setDate(d.getDate() + i);
      dates.push(d.toISOString().slice(0, 10));
    }

    return successResponse(res, {
      project: { id: project._id, name: project.name, code: project.code },
      period: { startDate: startDate.toISOString().slice(0, 10), days: daysNum },
      progressHistory: progressData,
      dailyOutput,
      dates
    }, '获取趋势成功');
  } catch (err) {
    next(err);
  }
}

async function recordDailyProgress(req, res, next) {
  try {
    const { projectId, targetLang, date } = req.body;

    if (!projectId || !targetLang) {
      throw new ValidationError('项目ID和目标语言必填');
    }

    const project = await Project.findById(projectId);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }

    const recordDate = date ? new Date(date) : new Date();
    recordDate.setHours(0, 0, 0, 0);

    const langCode = targetLang.toUpperCase();
    const langConfig = project.targetLanguages.find(tl => tl.code.toUpperCase() === langCode);
    if (!langConfig) {
      throw new ValidationError('目标语言不在项目配置中');
    }

    const [approved, total] = await Promise.all([
      TranslationUnit.countDocuments({
        project: projectId,
        'targetLanguage.code': langCode,
        status: config.translationUnitStatus.APPROVED,
        updatedAt: { $lte: new Date(recordDate.getTime() + 86400000) }
      }),
      TranslationUnit.countDocuments({
        project: projectId,
        'targetLanguage.code': langCode
      })
    ]);

    const updated = await ProjectDailyProgress.findOneAndUpdate(
      {
        project: projectId,
        date: recordDate,
        'targetLanguage.code': langCode
      },
      {
        $set: {
          project: projectId,
          date: recordDate,
          targetLanguage: {
            code: langCode,
            name: langConfig.name
          },
          unitsCompleted: approved,
          wordsCompleted: 0,
          cumulativeProgress: total > 0 ? Math.round((approved / total) * 100) : 0
        }
      },
      { upsert: true, new: true }
    );

    return successResponse(res, updated, '记录成功');
  } catch (err) {
    next(err);
  }
}

async function getOverviewDashboard(req, res, next) {
  try {
    const canViewAll = [config.roles.ADMIN, config.roles.PROJECT_MANAGER].includes(req.user.role);

    let projectQuery = {};
    if (req.user.role === config.roles.CLIENT) {
      projectQuery = { client: req.user._id };
    } else if (req.user.role === config.roles.TRANSLATOR) {
      projectQuery = {
        $or: [
          { assignedTranslators: req.user._id },
          { projectManager: req.user._id }
        ]
      };
    } else if (req.user.role === config.roles.REVIEWER) {
      projectQuery = {
        $or: [
          { assignedReviewers: req.user._id },
          { projectManager: req.user._id }
        ]
      };
    }

    const [
      totalProjects,
      inProgressProjects,
      completedProjects,
      totalUnits,
      pendingUnits,
      inReviewUnits,
      approvedUnits,
      totalTmEntries,
      totalTerms
    ] = await Promise.all([
      Project.countDocuments(projectQuery),
      Project.countDocuments({ ...projectQuery, status: config.projectStatus.IN_PROGRESS }),
      Project.countDocuments({ ...projectQuery, status: config.projectStatus.COMPLETED }),
      TranslationUnit.countDocuments({}),
      TranslationUnit.countDocuments({ status: config.translationUnitStatus.PENDING }),
      TranslationUnit.countDocuments({ status: config.translationUnitStatus.IN_REVIEW }),
      TranslationUnit.countDocuments({ status: config.translationUnitStatus.APPROVED }),
      require('../models/TranslationMemory').countDocuments({ isVerified: true }),
      require('../models/Term').countDocuments({ forbidden: false })
    ]);

    const recentProjects = await Project.find(projectQuery)
      .populate('client', 'realName')
      .populate('projectManager', 'realName')
      .sort({ updatedAt: -1 })
      .limit(10);

    return successResponse(res, {
      projectStats: {
        total: totalProjects,
        inProgress: inProgressProjects,
        completed: completedProjects,
        draft: totalProjects - inProgressProjects - completedProjects
      },
      unitStats: {
        total: totalUnits,
        pending: pendingUnits,
        inReview: inReviewUnits,
        approved: approvedUnits,
        completionRate: totalUnits > 0 ? Math.round((approvedUnits / totalUnits) * 100) : 0
      },
      knowledgeBaseStats: {
        tmEntries: totalTmEntries,
        termEntries: totalTerms
      },
      recentProjects
    }, '获取概览成功');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getTranslatorMonthlyStats,
  getTranslatorRanking,
  getProjectProgress,
  getProjectDailyTrend,
  recordDailyProgress,
  getOverviewDashboard
};
