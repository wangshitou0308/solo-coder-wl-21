const Joi = require('joi');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const crypto = require('crypto');
const Project = require('../models/Project');
const ProjectFile = require('../models/ProjectFile');
const TranslationUnit = require('../models/TranslationUnit');
const User = require('../models/User');
const config = require('../config');
const {
  successResponse,
  paginatedResponse,
  ValidationError,
  NotFoundError,
  ForbiddenError,
  ConflictError,
  AppError
} = require('../utils/errors');
const logger = require('../utils/logger');
const { parseFile, detectFormat } = require('../utils/fileParser');

const createProjectSchema = Joi.object({
  name: Joi.string().min(1).max(200).required(),
  code: Joi.string().min(2).max(20).uppercase().regex(/^[A-Z0-9_-]+$/).required(),
  description: Joi.string().max(1000).optional().allow(''),
  sourceLanguage: Joi.object({
    code: Joi.string().uppercase().max(10).required(),
    name: Joi.string().required()
  }).required(),
  targetLanguages: Joi.array().items(
    Joi.object({
      code: Joi.string().uppercase().max(10).required(),
      name: Joi.string().required()
    })
  ).min(1).required(),
  domain: Joi.string().optional().default('general'),
  client: Joi.string().required(),
  projectManager: Joi.string().required(),
  assignedTranslators: Joi.array().items(Joi.string()).optional(),
  assignedReviewers: Joi.array().items(Joi.string()).optional(),
  priority: Joi.string().valid('low', 'normal', 'high', 'urgent').optional(),
  deadline: Joi.date().optional(),
  startDate: Joi.date().optional(),
  useGlossary: Joi.boolean().optional(),
  useTranslationMemory: Joi.boolean().optional(),
  tmMatchThreshold: Joi.number().min(0).max(1).optional()
});

const updateProjectSchema = Joi.object({
  name: Joi.string().min(1).max(200).optional(),
  description: Joi.string().max(1000).optional().allow(''),
  targetLanguages: Joi.array().items(
    Joi.object({
      code: Joi.string().uppercase().max(10).required(),
      name: Joi.string().required()
    })
  ).optional(),
  domain: Joi.string().optional(),
  client: Joi.string().optional(),
  projectManager: Joi.string().optional(),
  assignedTranslators: Joi.array().items(Joi.string()).optional(),
  assignedReviewers: Joi.array().items(Joi.string()).optional(),
  status: Joi.string().valid(...Object.values(config.projectStatus)).optional(),
  priority: Joi.string().valid('low', 'normal', 'high', 'urgent').optional(),
  deadline: Joi.date().optional(),
  startDate: Joi.date().optional(),
  useGlossary: Joi.boolean().optional(),
  useTranslationMemory: Joi.boolean().optional(),
  tmMatchThreshold: Joi.number().min(0).max(1).optional()
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = config.upload.dir;
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const hash = crypto.randomBytes(8).toString('hex');
    const ext = path.extname(file.originalname);
    cb(null, `${timestamp}_${hash}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: config.upload.maxSize,
    files: 10
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (config.upload.allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new ValidationError(`不支持的文件格式: ${ext}`));
    }
  }
});

async function createProject(req, res, next) {
  try {
    const { error, value } = createProjectSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const existing = await Project.findOne({ code: value.code });
    if (existing) {
      throw new ConflictError('项目代码已存在');
    }
    
    const client = await User.findOne({ _id: value.client, role: config.roles.CLIENT });
    if (!client) {
      throw new ValidationError('客户用户不存在');
    }
    
    const pm = await User.findOne({ 
      _id: value.projectManager, 
      role: { $in: [config.roles.PROJECT_MANAGER, config.roles.ADMIN] } 
    });
    if (!pm) {
      throw new ValidationError('项目经理用户不存在');
    }
    
    const project = new Project({
      ...value,
      targetLanguages: value.targetLanguages.map(lang => ({
        ...lang,
        progress: 0,
        completedUnits: 0,
        totalUnits: 0
      })),
      createdBy: req.user._id
    });
    
    await project.save();
    
    logger.info(`Project created: ${project.code} by ${req.user.username}`);
    
    return successResponse(res, project, '项目创建成功', 201);
  } catch (err) {
    next(err);
  }
}

async function listProjects(req, res, next) {
  try {
    const {
      page = 1,
      limit = 20,
      status,
      priority,
      client,
      manager,
      search,
      sourceLang,
      targetLang,
      domain
    } = req.query;
    
    const query = {};
    
    const userRole = req.user.role;
    const userId = req.user._id;
    
    if (userRole === config.roles.CLIENT) {
      query.client = userId;
    } else if (userRole === config.roles.TRANSLATOR) {
      query.$or = [
        { assignedTranslators: userId },
        { projectManager: userId }
      ];
    } else if (userRole === config.roles.REVIEWER) {
      query.$or = [
        { assignedReviewers: userId },
        { projectManager: userId }
      ];
    } else if (userRole === config.roles.PROJECT_MANAGER) {
      query.projectManager = userId;
    }
    
    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (client) query.client = client;
    if (manager) query.projectManager = manager;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['targetLanguages.code'] = targetLang.toUpperCase();
    if (domain) query.domain = domain;
    
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }
    
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    
    const [projects, total] = await Promise.all([
      Project.find(query)
        .populate('client', 'username realName email')
        .populate('projectManager', 'username realName email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Project.countDocuments(query)
    ]);
    
    return paginatedResponse(res, projects, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function getProject(req, res, next) {
  try {
    const project = await Project.findById(req.params.id)
      .populate('client', 'username realName email')
      .populate('projectManager', 'username realName email')
      .populate('assignedTranslators', 'username realName email languages')
      .populate('assignedReviewers', 'username realName email languages');
    
    if (!project) {
      throw new NotFoundError('项目不存在');
    }
    
    return successResponse(res, project, '获取项目成功');
  } catch (err) {
    next(err);
  }
}

async function updateProject(req, res, next) {
  try {
    const { error, value } = updateProjectSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const project = await Project.findById(req.params.id);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }
    
    const canManage = req.user.role === config.roles.ADMIN || 
                      req.user._id.toString() === project.projectManager.toString();
    if (!canManage) {
      throw new ForbiddenError('无权修改此项目');
    }
    
    project.set({ ...value, updatedBy: req.user._id });
    
    if (value.status === config.projectStatus.COMPLETED && project.status !== config.projectStatus.COMPLETED) {
      project.completionDate = new Date();
    }
    
    await project.save();
    
    logger.info(`Project ${project.code} updated by ${req.user.username}`);
    
    return successResponse(res, project, '更新成功');
  } catch (err) {
    next(err);
  }
}

async function deleteProject(req, res, next) {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }
    
    const canDelete = req.user.role === config.roles.ADMIN;
    if (!canDelete) {
      throw new ForbiddenError('无权删除项目');
    }
    
    await Promise.all([
      Project.findByIdAndDelete(req.params.id),
      ProjectFile.deleteMany({ project: req.params.id }),
      TranslationUnit.deleteMany({ project: req.params.id })
    ]);
    
    logger.warn(`Project ${project.code} deleted by ${req.user.username}`);
    
    return successResponse(res, null, '删除成功');
  } catch (err) {
    next(err);
  }
}

async function uploadFiles(req, res, next) {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }
    
    const canUpload = req.user.role === config.roles.ADMIN || 
                      req.user._id.toString() === project.projectManager.toString();
    if (!canUpload) {
      throw new ForbiddenError('无权上传文件到此项目');
    }
    
    if (!req.files || req.files.length === 0) {
      throw new ValidationError('请选择要上传的文件');
    }
    
    const results = [];
    
    for (const file of req.files) {
      const ext = path.extname(file.originalname).toLowerCase();
      const format = detectFormat(file.originalname);
      
      const projectFile = new ProjectFile({
        project: project._id,
        filename: file.filename,
        originalName: file.originalname,
        mimeType: file.mimetype,
        extension: ext,
        fileSize: file.size,
        storagePath: file.path,
        format,
        status: 'parsing',
        uploadedBy: req.user._id
      });
      
      try {
        await projectFile.save();
        
        const parsed = await parseFile(file.path, file.originalname);
        
        const unitsToInsert = [];
        let wordCount = 0;
        
        for (const targetLang of project.targetLanguages) {
          parsed.segments.forEach((seg, idx) => {
            const wc = seg.text.trim().split(/\s+/).filter(w => w).length;
            wordCount += wc;
            unitsToInsert.push({
              project: project._id,
              file: projectFile._id,
              segmentId: seg.id,
              segmentIndex: seg.index,
              sourceLanguage: project.sourceLanguage,
              targetLanguage: targetLang,
              sourceText: seg.text,
              context: seg.context,
              status: config.translationUnitStatus.PENDING,
              wordCount: wc
            });
          });
        }
        
        if (unitsToInsert.length > 0) {
          await TranslationUnit.insertMany(unitsToInsert, { ordered: false });
        }
        
        projectFile.status = 'parsed';
        projectFile.parsedUnitCount = parsed.segmentCount;
        projectFile.wordCount = wordCount;
        await projectFile.save();
        
        project.unitCount += unitsToInsert.length;
        project.wordCount += wordCount;
        
        project.targetLanguages.forEach(tl => {
          tl.totalUnits += parsed.segmentCount;
        });
        
        await project.save();
        
        results.push({
          file: projectFile,
          segmentsParsed: parsed.segmentCount,
          unitsCreated: unitsToInsert.length,
          wordCount
        });
        
        logger.info(`File ${file.originalname} parsed for project ${project.code}: ${parsed.segmentCount} segments`);
        
      } catch (parseError) {
        projectFile.status = 'failed';
        projectFile.parseError = parseError.message;
        await projectFile.save();
        
        results.push({
          file: projectFile,
          error: parseError.message
        });
        
        logger.error(`Failed to parse file ${file.originalname}:`, parseError);
      }
    }
    
    return successResponse(res, results, '文件上传处理完成', 201);
  } catch (err) {
    next(err);
  }
}

async function listProjectFiles(req, res, next) {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }
    
    const files = await ProjectFile.find({ project: req.params.id })
      .populate('uploadedBy', 'username realName')
      .sort({ createdAt: -1 });
    
    return successResponse(res, files, '获取文件列表成功');
  } catch (err) {
    next(err);
  }
}

async function deleteProjectFile(req, res, next) {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      throw new NotFoundError('项目不存在');
    }
    
    const file = await ProjectFile.findById(req.params.fileId);
    if (!file || file.project.toString() !== req.params.id) {
      throw new NotFoundError('文件不存在');
    }
    
    const canDelete = req.user.role === config.roles.ADMIN || 
                      req.user._id.toString() === project.projectManager.toString();
    if (!canDelete) {
      throw new ForbiddenError('无权删除此文件');
    }
    
    if (fs.existsSync(file.storagePath)) {
      fs.unlinkSync(file.storagePath);
    }
    
    await Promise.all([
      ProjectFile.findByIdAndDelete(req.params.fileId),
      TranslationUnit.deleteMany({ file: req.params.fileId })
    ]);
    
    logger.info(`File ${file.originalName} deleted from project ${project.code}`);
    
    return successResponse(res, null, '文件删除成功');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  upload,
  createProject,
  listProjects,
  getProject,
  updateProject,
  deleteProject,
  uploadFiles,
  listProjectFiles,
  deleteProjectFile
};
