const Joi = require('joi');
const Ticket = require('../models/Ticket');
const TranslationUnit = require('../models/TranslationUnit');
const Project = require('../models/Project');
const User = require('../models/User');
const config = require('../config');
const {
  successResponse,
  paginatedResponse,
  ValidationError,
  NotFoundError,
  ForbiddenError
} = require('../utils/errors');
const logger = require('../utils/logger');

const createTicketSchema = Joi.object({
  project: Joi.string().required(),
  translationUnit: Joi.string().required(),
  title: Joi.string().min(1).max(200).required(),
  description: Joi.string().min(1).max(2000).required(),
  type: Joi.string().valid('translation_error', 'term_conflict', 'style_issue', 'context_missing', 'other').default('other'),
  priority: Joi.string().valid('low', 'normal', 'high', 'urgent').default('normal'),
  attachments: Joi.array().items(Joi.string()).optional(),
  tags: Joi.array().items(Joi.string()).optional(),
  dueDate: Joi.date().optional()
});

const updateTicketSchema = Joi.object({
  title: Joi.string().min(1).max(200).optional(),
  description: Joi.string().min(1).max(2000).optional(),
  type: Joi.string().valid('translation_error', 'term_conflict', 'style_issue', 'context_missing', 'other').optional(),
  priority: Joi.string().valid('low', 'normal', 'high', 'urgent').optional(),
  status: Joi.string().valid(...Object.values(config.ticketStatus)).optional(),
  assignee: Joi.string().optional().allow(null),
  attachments: Joi.array().items(Joi.string()).optional(),
  tags: Joi.array().items(Joi.string()).optional(),
  dueDate: Joi.date().optional().allow(null),
  resolution: Joi.string().max(2000).optional().allow('')
});

const commentSchema = Joi.object({
  content: Joi.string().min(1).max(2000).required(),
  attachments: Joi.array().items(Joi.string()).optional()
});

async function createTicket(req, res, next) {
  try {
    const { error, value } = createTicketSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }

    const [project, unit] = await Promise.all([
      Project.findById(value.project),
      TranslationUnit.findById(value.translationUnit).populate('reviewedBy')
    ]);

    if (!project) {
      throw new NotFoundError('项目不存在');
    }

    if (!unit) {
      throw new NotFoundError('翻译单元不存在');
    }

    if (unit.project.toString() !== project._id.toString()) {
      throw new ValidationError('翻译单元不属于此项目');
    }

    const canCreate = req.user.role === config.roles.ADMIN ||
      req.user.role === config.roles.CLIENT ||
      project.client.toString() === req.user._id.toString() ||
      project.projectManager.toString() === req.user._id.toString();

    if (!canCreate) {
      throw new ForbiddenError('无权创建工单');
    }

    if (req.user.role === config.roles.CLIENT && project.client.toString() !== req.user._id.toString()) {
      throw new ForbiddenError('您不是此项目的客户');
    }

    if (unit.status !== config.translationUnitStatus.APPROVED &&
        unit.status !== config.translationUnitStatus.REVIEWED) {
      throw new ValidationError('只能对已审核的译文提出异议');
    }

    const ticket = new Ticket({
      ...value,
      createdBy: req.user._id,
      client: req.user.role === config.roles.CLIENT ? req.user._id : project.client,
      originalReviewer: unit.reviewedBy?._id || unit.assignedReviewer,
      assignee: unit.reviewedBy?._id || unit.assignedReviewer || project.projectManager
    });

    if (ticket.assignee) {
      ticket.assignedAt = new Date();
    }

    await ticket.save();

    await TranslationUnit.findByIdAndUpdate(unit._id, {
      $set: { status: config.translationUnitStatus.DISPUTED }
    });

    logger.info(`Ticket ${ticket._id} created by ${req.user.username} for unit ${unit._id}`);

    return successResponse(res, ticket, '工单创建成功', 201);
  } catch (err) {
    next(err);
  }
}

async function listTickets(req, res, next) {
  try {
    const {
      page = 1,
      limit = 20,
      status,
      priority,
      type,
      projectId,
      assignee,
      createdBy,
      search,
      dateFrom,
      dateTo
    } = req.query;

    const query = {};

    if (req.user.role === config.roles.CLIENT) {
      query.client = req.user._id;
    } else if (req.user.role === config.roles.REVIEWER) {
      query.$or = [
        { originalReviewer: req.user._id },
        { assignee: req.user._id },
        { createdBy: req.user._id }
      ];
    } else if (req.user.role === config.roles.TRANSLATOR) {
      query.createdBy = req.user._id;
    } else if (req.user.role === config.roles.PROJECT_MANAGER) {
      const myProjects = await Project.find({ projectManager: req.user._id }, '_id');
      const projectIds = myProjects.map(p => p._id);
      query.$or = [
        { project: { $in: projectIds } },
        { createdBy: req.user._id }
      ];
    }

    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (type) query.type = type;
    if (projectId) query.project = projectId;
    if (assignee) query.assignee = assignee;
    if (createdBy) query.createdBy = createdBy;

    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) query.createdAt.$gte = new Date(dateFrom);
      if (dateTo) query.createdAt.$lte = new Date(dateTo);
    }

    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;

    const [tickets, total] = await Promise.all([
      Ticket.find(query)
        .populate('project', 'name code')
        .populate('translationUnit', 'sourceText targetText segmentIndex')
        .populate('createdBy', 'username realName avatar')
        .populate('client', 'username realName')
        .populate('originalReviewer', 'username realName')
        .populate('assignee', 'username realName')
        .populate('resolvedBy', 'username realName')
        .populate('comments.commenter', 'username realName avatar role')
        .sort({ priority: -1, createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Ticket.countDocuments(query)
    ]);

    return paginatedResponse(res, tickets, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function getTicket(req, res, next) {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('project', 'name code client projectManager')
      .populate('translationUnit', 'sourceText targetText status revisions context')
      .populate('createdBy', 'username realName avatar role')
      .populate('client', 'username realName')
      .populate('originalReviewer', 'username realName')
      .populate('assignee', 'username realName')
      .populate('resolvedBy', 'username realName')
      .populate('comments.commenter', 'username realName avatar role');

    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const canView = req.user.role === config.roles.ADMIN ||
      ticket.createdBy.toString() === req.user._id.toString() ||
      (ticket.client && ticket.client.toString() === req.user._id.toString()) ||
      (ticket.assignee && ticket.assignee.toString() === req.user._id.toString()) ||
      (ticket.originalReviewer && ticket.originalReviewer.toString() === req.user._id.toString()) ||
      (ticket.project && ticket.project.projectManager && ticket.project.projectManager.toString() === req.user._id.toString());

    if (!canView) {
      throw new ForbiddenError('无权查看此工单');
    }

    return successResponse(res, ticket, '获取成功');
  } catch (err) {
    next(err);
  }
}

async function updateTicket(req, res, next) {
  try {
    const { error, value } = updateTicketSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }

    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const canUpdate = req.user.role === config.roles.ADMIN ||
      ticket.createdBy.toString() === req.user._id.toString() ||
      (ticket.assignee && ticket.assignee.toString() === req.user._id.toString()) ||
      (ticket.project &&
        (await Project.findById(ticket.project))?.projectManager?.toString() === req.user._id.toString());

    if (!canUpdate) {
      throw new ForbiddenError('无权修改此工单');
    }

    const previousStatus = ticket.status;
    const previousAssignee = ticket.assignee;

    ticket.set(value);

    if (value.assignee && (!previousAssignee || previousAssignee.toString() !== value.assignee.toString())) {
      ticket.assignedAt = new Date();
    }

    if (value.status === config.ticketStatus.RESOLVED && previousStatus !== config.ticketStatus.RESOLVED) {
      ticket.resolvedAt = new Date();
      ticket.resolvedBy = req.user._id;

      if (ticket.translationUnit) {
        await TranslationUnit.findByIdAndUpdate(ticket.translationUnit, {
          $set: { status: config.translationUnitStatus.APPROVED }
        });
      }
    }

    if (value.status === config.ticketStatus.IN_PROGRESS && previousStatus === config.ticketStatus.OPEN) {
      if (ticket.translationUnit) {
        await TranslationUnit.findByIdAndUpdate(ticket.translationUnit, {
          $set: { status: config.translationUnitStatus.IN_REVIEW }
        });
      }
    }

    await ticket.save();

    logger.info(`Ticket ${ticket._id} updated by ${req.user.username}, status: ${previousStatus} -> ${ticket.status}`);

    return successResponse(res, ticket, '更新成功');
  } catch (err) {
    next(err);
  }
}

async function addComment(req, res, next) {
  try {
    const { error, value } = commentSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }

    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const canComment = req.user.role === config.roles.ADMIN ||
      ticket.createdBy.toString() === req.user._id.toString() ||
      (ticket.client && ticket.client.toString() === req.user._id.toString()) ||
      (ticket.assignee && ticket.assignee.toString() === req.user._id.toString()) ||
      (ticket.originalReviewer && ticket.originalReviewer.toString() === req.user._id.toString()) ||
      (ticket.project &&
        (await Project.findById(ticket.project))?.projectManager?.toString() === req.user._id.toString());

    if (!canComment) {
      throw new ForbiddenError('无权对此工单评论');
    }

    const comment = {
      commenter: req.user._id,
      content: value.content,
      attachments: value.attachments || [],
      createdAt: new Date()
    };

    ticket.comments.push(comment);

    if (ticket.status === config.ticketStatus.OPEN) {
      ticket.status = config.ticketStatus.IN_PROGRESS;
    }

    await ticket.save();

    await ticket.populate('comments.commenter', 'username realName avatar role');

    const newComment = ticket.comments[ticket.comments.length - 1];

    logger.info(`Comment added to ticket ${ticket._id} by ${req.user.username}`);

    return successResponse(res, newComment, '评论成功', 201);
  } catch (err) {
    next(err);
  }
}

async function assignTicket(req, res, next) {
  try {
    const { assignee } = req.body;

    if (!assignee) {
      throw new ValidationError('请指定处理人');
    }

    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const user = await User.findById(assignee);
    if (!user || user.status !== 'active') {
      throw new ValidationError('指定的用户不存在或无效');
    }

    const canAssign = req.user.role === config.roles.ADMIN ||
      (ticket.project &&
        (await Project.findById(ticket.project))?.projectManager?.toString() === req.user._id.toString());

    if (!canAssign) {
      throw new ForbiddenError('无权分配此工单');
    }

    ticket.assignee = assignee;
    ticket.assignedAt = new Date();
    if (ticket.status === config.ticketStatus.OPEN) {
      ticket.status = config.ticketStatus.IN_PROGRESS;
    }

    await ticket.save();

    logger.info(`Ticket ${ticket._id} assigned to ${user.username} by ${req.user.username}`);

    return successResponse(res, ticket, '分配成功');
  } catch (err) {
    next(err);
  }
}

async function resolveTicket(req, res, next) {
  try {
    const { resolution } = req.body;

    if (!resolution || !resolution.trim()) {
      throw new ValidationError('请填写解决方案');
    }

    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const canResolve = req.user.role === config.roles.ADMIN ||
      (ticket.assignee && ticket.assignee.toString() === req.user._id.toString()) ||
      (ticket.project &&
        (await Project.findById(ticket.project))?.projectManager?.toString() === req.user._id.toString());

    if (!canResolve) {
      throw new ForbiddenError('无权解决此工单');
    }

    ticket.status = config.ticketStatus.RESOLVED;
    ticket.resolution = resolution;
    ticket.resolvedAt = new Date();
    ticket.resolvedBy = req.user._id;

    if (ticket.translationUnit) {
      await TranslationUnit.findByIdAndUpdate(ticket.translationUnit, {
        $set: { status: config.translationUnitStatus.APPROVED }
      });
    }

    await ticket.save();

    logger.info(`Ticket ${ticket._id} resolved by ${req.user.username}`);

    return successResponse(res, ticket, '工单已解决');
  } catch (err) {
    next(err);
  }
}

async function closeTicket(req, res, next) {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const canClose = req.user.role === config.roles.ADMIN ||
      ticket.createdBy.toString() === req.user._id.toString() ||
      (ticket.client && ticket.client.toString() === req.user._id.toString()) ||
      (ticket.project &&
        (await Project.findById(ticket.project))?.projectManager?.toString() === req.user._id.toString());

    if (!canClose) {
      throw new ForbiddenError('无权关闭此工单');
    }

    ticket.status = config.ticketStatus.CLOSED;

    await ticket.save();

    logger.info(`Ticket ${ticket._id} closed by ${req.user.username}`);

    return successResponse(res, ticket, '工单已关闭');
  } catch (err) {
    next(err);
  }
}

async function deleteTicket(req, res, next) {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      throw new NotFoundError('工单不存在');
    }

    const canDelete = req.user.role === config.roles.ADMIN ||
      (ticket.createdBy.toString() === req.user._id.toString() && ticket.status === config.ticketStatus.OPEN);

    if (!canDelete) {
      throw new ForbiddenError('无权删除此工单');
    }

    await Ticket.findByIdAndDelete(req.params.id);

    logger.warn(`Ticket ${ticket._id} deleted by ${req.user.username}`);

    return successResponse(res, null, '删除成功');
  } catch (err) {
    next(err);
  }
}

async function getTicketStatistics(req, res, next) {
  try {
    const { projectId } = req.query;

    const baseQuery = {};
    if (projectId) baseQuery.project = projectId;

    if (req.user.role === config.roles.CLIENT) {
      baseQuery.client = req.user._id;
    } else if (req.user.role === config.roles.REVIEWER) {
      baseQuery.$or = [
        { originalReviewer: req.user._id },
        { assignee: req.user._id }
      ];
    } else if (req.user.role === config.roles.PROJECT_MANAGER) {
      const myProjects = await Project.find({ projectManager: req.user._id }, '_id');
      baseQuery.project = { $in: myProjects.map(p => p._id) };
    }

    const stats = await Ticket.aggregate([
      { $match: baseQuery },
      {
        $facet: {
          total: [{ $count: 'count' }],
          byStatus: [
            { $group: { _id: '$status', count: { $sum: 1 } } }
          ],
          byPriority: [
            { $group: { _id: '$priority', count: { $sum: 1 } } }
          ],
          byType: [
            { $group: { _id: '$type', count: { $sum: 1 } } }
          ],
          open: [
            { $match: { status: config.ticketStatus.OPEN } },
            { $count: 'count' }
          ],
          inProgress: [
            { $match: { status: config.ticketStatus.IN_PROGRESS } },
            { $count: 'count' }
          ],
          resolved: [
            { $match: { status: config.ticketStatus.RESOLVED } },
            { $count: 'count' }
          ],
          avgResolutionTime: [
            { $match: { resolvedAt: { $exists: true } } },
            {
              $group: {
                _id: null,
                avgMs: { $avg: { $subtract: ['$resolvedAt', '$createdAt'] } }
              }
            }
          ]
        }
      }
    ]);

    const result = stats[0];
    const avgMs = result.avgResolutionTime[0]?.avgMs || 0;
    const avgHours = avgMs > 0 ? (avgMs / 3600000).toFixed(1) : 0;

    return successResponse(res, {
      total: result.total[0]?.count || 0,
      open: result.open[0]?.count || 0,
      inProgress: result.inProgress[0]?.count || 0,
      resolved: result.resolved[0]?.count || 0,
      closed: result.byStatus.find(s => s._id === config.ticketStatus.CLOSED)?.count || 0,
      byStatus: result.byStatus,
      byPriority: result.byPriority,
      byType: result.byType,
      avgResolutionHours: avgHours
    }, '统计获取成功');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createTicket,
  listTickets,
  getTicket,
  updateTicket,
  addComment,
  assignTicket,
  resolveTicket,
  closeTicket,
  deleteTicket,
  getTicketStatistics
};
