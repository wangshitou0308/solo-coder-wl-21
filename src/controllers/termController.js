const Joi = require('joi');
const XLSX = require('xlsx');
const { parseStringPromise, Builder } = require('xml2js');
const Term = require('../models/Term');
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
const { invalidateTermsCache, matchTermsInText } = require('../services/termMatchingService');

const createTermSchema = Joi.object({
  scope: Joi.string().valid('global', 'project').required(),
  project: Joi.string().when('scope', { is: 'project', then: Joi.required() }),
  sourceTerm: Joi.string().min(1).max(500).required(),
  sourceLanguage: Joi.object({
    code: Joi.string().uppercase().max(10).required(),
    name: Joi.string().required()
  }).required(),
  translations: Joi.array().items(
    Joi.object({
      language: Joi.object({
        code: Joi.string().uppercase().max(10).required(),
        name: Joi.string().required()
      }).required(),
      text: Joi.string().min(1).max(500).required(),
      status: Joi.string().valid('preferred', 'allowed', 'deprecated', 'forbidden').optional()
    })
  ).min(1).required(),
  partOfSpeech: Joi.string().valid('noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'other').optional(),
  domain: Joi.array().items(Joi.string()).optional(),
  caseSensitive: Joi.boolean().optional(),
  forbidden: Joi.boolean().optional(),
  forbiddenReason: Joi.string().optional().allow(''),
  definition: Joi.string().optional().allow(''),
  example: Joi.string().optional().allow(''),
  usageNote: Joi.string().optional().allow(''),
  synonyms: Joi.array().items(Joi.string()).optional(),
  tags: Joi.array().items(Joi.string()).optional()
});

const updateTermSchema = Joi.object({
  sourceTerm: Joi.string().min(1).max(500).optional(),
  translations: Joi.array().items(
    Joi.object({
      language: Joi.object({
        code: Joi.string().uppercase().max(10).required(),
        name: Joi.string().required()
      }).required(),
      text: Joi.string().min(1).max(500).required(),
      status: Joi.string().valid('preferred', 'allowed', 'deprecated', 'forbidden').optional()
    })
  ).optional(),
  partOfSpeech: Joi.string().valid('noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'other').optional(),
  domain: Joi.array().items(Joi.string()).optional(),
  caseSensitive: Joi.boolean().optional(),
  forbidden: Joi.boolean().optional(),
  forbiddenReason: Joi.string().optional().allow(''),
  definition: Joi.string().optional().allow(''),
  example: Joi.string().optional().allow(''),
  usageNote: Joi.string().optional().allow(''),
  synonyms: Joi.array().items(Joi.string()).optional(),
  tags: Joi.array().items(Joi.string()).optional()
});

async function createTerm(req, res, next) {
  try {
    const { error, value } = createTermSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    if (value.scope === 'project') {
      const project = await Project.findById(value.project);
      if (!project) {
        throw new NotFoundError('项目不存在');
      }
      
      const canAdd = req.user.role === config.roles.ADMIN ||
                     project.projectManager.toString() === req.user._id.toString();
      if (!canAdd) {
        throw new ForbiddenError('无权在此项目添加术语');
      }
    } else {
      if (req.user.role !== config.roles.ADMIN && req.user.role !== config.roles.PROJECT_MANAGER) {
        throw new ForbiddenError('无权添加全局术语');
      }
    }
    
    const normalizedTerm = value.sourceTerm.toLowerCase().trim();
    const duplicateQuery = {
      scope: value.scope,
      sourceTermNormalized: normalizedTerm,
      'sourceLanguage.code': value.sourceLanguage.code
    };
    if (value.scope === 'project') {
      duplicateQuery.project = value.project;
    }
    
    const duplicate = await Term.findOne(duplicateQuery);
    if (duplicate) {
      return successResponse(res, duplicate, '术语已存在');
    }
    
    const term = new Term({
      ...value,
      createdBy: req.user._id,
      updatedBy: req.user._id
    });
    
    await term.save();
    await invalidateTermsCache(value.scope, value.project, value.sourceLanguage.code);
    
    logger.info(`Term created: ${term.sourceTerm} (${term.scope}) by ${req.user.username}`);
    
    return successResponse(res, term, '术语创建成功', 201);
  } catch (err) {
    next(err);
  }
}

async function listTerms(req, res, next) {
  try {
    const {
      page = 1,
      limit = 50,
      scope,
      projectId,
      sourceLang,
      targetLang,
      domain,
      forbidden,
      partOfSpeech,
      search,
      tag
    } = req.query;
    
    const query = {};
    
    if (scope) query.scope = scope;
    if (projectId) query.project = projectId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    if (targetLang) query['translations.language.code'] = targetLang.toUpperCase();
    if (domain) query.domain = domain;
    if (forbidden !== undefined) query.forbidden = forbidden === 'true';
    if (partOfSpeech) query.partOfSpeech = partOfSpeech;
    if (tag) query.tags = tag;
    
    if (search) {
      query.$or = [
        { sourceTerm: { $regex: search, $options: 'i' } },
        { sourceTermNormalized: { $regex: search.toLowerCase() } },
        { 'translations.text': { $regex: search, $options: 'i' } },
        { definition: { $regex: search, $options: 'i' } },
        { synonyms: { $regex: search, $options: 'i' } }
      ];
    }
    
    if (req.user.role === config.roles.CLIENT) {
      const projects = await Project.find({ client: req.user._id }, '_id');
      const projectIds = projects.map(p => p._id.toString());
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
      const projectIds = projects.map(p => p._id.toString());
      query.$or = [
        { scope: 'global' },
        ...(projectIds.length > 0 ? [{ scope: 'project', project: { $in: projectIds } }] : [])
      ];
    }
    
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    
    const [terms, total] = await Promise.all([
      Term.find(query)
        .populate('project', 'name code')
        .populate('createdBy', 'username realName')
        .sort({ sourceTerm: 1 })
        .skip(skip)
        .limit(limitNum),
      Term.countDocuments(query)
    ]);
    
    return paginatedResponse(res, terms, pageNum, limitNum, total);
  } catch (err) {
    next(err);
  }
}

async function getTerm(req, res, next) {
  try {
    const term = await Term.findById(req.params.id)
      .populate('project', 'name code')
      .populate('createdBy', 'username realName')
      .populate('updatedBy', 'username realName');
    
    if (!term) {
      throw new NotFoundError('术语不存在');
    }
    
    return successResponse(res, term, '获取成功');
  } catch (err) {
    next(err);
  }
}

async function updateTerm(req, res, next) {
  try {
    const { error, value } = updateTermSchema.validate(req.body);
    if (error) {
      throw new ValidationError(error.details.map(d => d.message).join('; '), error.details);
    }
    
    const term = await Term.findById(req.params.id);
    if (!term) {
      throw new NotFoundError('术语不存在');
    }
    
    const canUpdate = req.user.role === config.roles.ADMIN ||
                      (term.scope === 'project' && term.project &&
                       term.project.toString() === (await Project.findById(term.project))?.projectManager?.toString());
    if (!canUpdate && req.user.role !== config.roles.PROJECT_MANAGER) {
      throw new ForbiddenError('无权修改此术语');
    }
    
    term.set({ ...value, updatedBy: req.user._id });
    await term.save();
    
    await invalidateTermsCache(term.scope, term.project, term.sourceLanguage.code);
    
    logger.info(`Term ${term._id} updated by ${req.user.username}`);
    
    return successResponse(res, term, '更新成功');
  } catch (err) {
    next(err);
  }
}

async function deleteTerm(req, res, next) {
  try {
    const term = await Term.findById(req.params.id);
    if (!term) {
      throw new NotFoundError('术语不存在');
    }
    
    const canDelete = req.user.role === config.roles.ADMIN ||
                      (term.scope === 'project' && term.project &&
                       term.project.toString() === (await Project.findById(term.project))?.projectManager?.toString());
    if (!canDelete) {
      throw new ForbiddenError('无权删除此术语');
    }
    
    await invalidateTermsCache(term.scope, term.project, term.sourceLanguage.code);
    await Term.findByIdAndDelete(req.params.id);
    
    logger.warn(`Term ${term._id} deleted by ${req.user.username}`);
    
    return successResponse(res, null, '删除成功');
  } catch (err) {
    next(err);
  }
}

async function matchTerms(req, res, next) {
  try {
    const { text, sourceLang, targetLang, projectId } = req.body;
    
    if (!text || !sourceLang) {
      throw new ValidationError('请提供文本和源语言');
    }
    
    const matches = await matchTermsInText(text, sourceLang, projectId, targetLang);
    
    return successResponse(res, { matches, matchCount: matches.length }, '匹配完成');
  } catch (err) {
    next(err);
  }
}

async function batchCreateTerms(req, res, next) {
  try {
    const { terms, scope, project } = req.body;
    
    if (!Array.isArray(terms) || terms.length === 0) {
      throw new ValidationError('请提供术语列表');
    }
    
    if (scope === 'project' && !project) {
      throw new ValidationError('项目级术语需要指定项目ID');
    }
    
    const results = { created: 0, updated: 0, failed: 0, errors: [] };
    
    for (let i = 0; i < terms.length; i++) {
      try {
        const termData = terms[i];
        const normalized = termData.sourceTerm.toLowerCase().trim();
        
        const query = {
          scope,
          sourceTermNormalized: normalized,
          'sourceLanguage.code': termData.sourceLanguage.code
        };
        if (scope === 'project') query.project = project;
        
        const existing = await Term.findOne(query);
        
        if (existing) {
          existing.translations = termData.translations;
          existing.updatedBy = req.user._id;
          if (termData.partOfSpeech) existing.partOfSpeech = termData.partOfSpeech;
          if (termData.domain) existing.domain = termData.domain;
          if (termData.forbidden !== undefined) existing.forbidden = termData.forbidden;
          await existing.save();
          await invalidateTermsCache(scope, project, termData.sourceLanguage.code);
          results.updated++;
        } else {
          const term = new Term({
            ...termData,
            scope,
            project: scope === 'project' ? project : null,
            createdBy: req.user._id,
            updatedBy: req.user._id
          });
          await term.save();
          await invalidateTermsCache(scope, project, termData.sourceLanguage.code);
          results.created++;
        }
      } catch (err) {
        results.failed++;
        results.errors.push({ index: i, error: err.message, term: terms[i] });
      }
    }
    
    logger.info(`Batch terms: ${results.created} created, ${results.updated} updated by ${req.user.username}`);
    
    return successResponse(res, results, '批量处理完成');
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
    if (domain) query.domain = domain;
    
    const terms = await Term.find(query).lean();
    
    const rows = [];
    
    for (const term of terms) {
      const baseRow = {
        '源术语': term.sourceTerm,
        '源语言': term.sourceLanguage.name + ` (${term.sourceLanguage.code})`,
        '词性': term.partOfSpeech,
        '领域': (term.domain || []).join('; '),
        '禁用': term.forbidden ? '是' : '否',
        '禁用原因': term.forbiddenReason || '',
        '定义': term.definition || '',
        '例句': term.example || '',
        '使用说明': term.usageNote || '',
        '同义词': (term.synonyms || []).join('; '),
        '标签': (term.tags || []).join('; '),
        '作用域': term.scope === 'global' ? '全局' : '项目'
      };
      
      if (targetLang) {
        const translation = term.translations.find(t => 
          t.language.code.toUpperCase() === targetLang.toUpperCase()
        );
        baseRow['目标语言'] = translation ? `${translation.language.name} (${translation.language.code})` : '';
        baseRow['译文'] = translation ? translation.text : '';
        baseRow['译文状态'] = translation ? 
          ({ preferred: '首选', allowed: '允许', deprecated: '不推荐', forbidden: '禁用' }[translation.status] || '') : '';
      } else {
        for (let i = 0; i < term.translations.length; i++) {
          const tr = term.translations[i];
          baseRow[`译文${i + 1}_语言`] = `${tr.language.name} (${tr.language.code})`;
          baseRow[`译文${i + 1}_文本`] = tr.text;
          baseRow[`译文${i + 1}_状态`] = 
            { preferred: '首选', allowed: '允许', deprecated: '不推荐', forbidden: '禁用' }[tr.status] || '';
        }
      }
      
      rows.push(baseRow);
    }
    
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(workbook, worksheet, '术语库');
    
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=termbase_export_${timestamp}.xlsx`);
    
    return res.send(buffer);
  } catch (err) {
    next(err);
  }
}

async function importFromExcel(req, res, next) {
  try {
    if (!req.file) {
      throw new ValidationError('请上传Excel文件');
    }
    
    const { scope = 'global', project = null } = req.body;
    
    const workbook = XLSX.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(worksheet);
    
    const results = { created: 0, updated: 0, failed: 0, errors: [] };
    
    for (let i = 0; i < rows.length; i++) {
      try {
        const row = rows[i];
        
        if (!row['源术语'] || !row['源语言']) {
          throw new Error('缺少源术语或源语言');
        }
        
        const sourceLangMatch = row['源语言'].match(/\(([A-Za-z]{2,10})\)/);
        const sourceLangCode = sourceLangMatch ? sourceLangMatch[1].toUpperCase() : 
          (row['源语言代码'] || row['源语言']).toUpperCase();
        const sourceLangName = row['源语言'].replace(/\s*\([^)]*\)/, '').trim();
        
        const translations = [];
        
        if (row['目标语言'] && row['译文']) {
          const targetLangMatch = row['目标语言'].match(/\(([A-Za-z]{2,10})\)/);
          const targetLangCode = targetLangMatch ? targetLangMatch[1].toUpperCase() : 
            (row['目标语言代码'] || targetLangCode).toUpperCase();
          const targetLangName = row['目标语言'].replace(/\s*\([^)]*\)/, '').trim();
          
          translations.push({
            language: { code: targetLangCode, name: targetLangName },
            text: row['译文'],
            status: row['译文状态'] ? 
              ({ '首选': 'preferred', '允许': 'allowed', '不推荐': 'deprecated', '禁用': 'forbidden' }[row['译文状态']] || 'preferred') 
              : 'preferred'
          });
        }
        
        if (translations.length === 0) {
          for (let j = 1; j <= 20; j++) {
            if (row[`译文${j}_文本`]) {
              const langStr = row[`译文${j}_语言`] || '';
              const match = langStr.match(/\(([A-Za-z]{2,10})\)/);
              const code = match ? match[1].toUpperCase() : '';
              const name = langStr.replace(/\s*\([^)]*\)/, '').trim();
              
              if (code && row[`译文${j}_文本`]) {
                translations.push({
                  language: { code, name: name || code },
                  text: row[`译文${j}_文本`],
                  status: row[`译文${j}_状态`] ?
                    ({ '首选': 'preferred', '允许': 'allowed', '不推荐': 'deprecated', '禁用': 'forbidden' }[row[`译文${j}_状态`]] || 'preferred')
                    : 'preferred'
                });
              }
            }
          }
        }
        
        if (translations.length === 0) {
          throw new Error('未找到有效译文');
        }
        
        const termData = {
          sourceTerm: row['源术语'].toString().trim(),
          sourceLanguage: { code: sourceLangCode, name: sourceLangName },
          translations,
          partOfSpeech: row['词性'] || 'other',
          domain: row['领域'] ? row['领域'].split(/[;,，；]/).map(s => s.trim()).filter(Boolean) : [],
          forbidden: row['禁用'] === '是' || row['禁用'] === true,
          forbiddenReason: row['禁用原因'] || '',
          definition: row['定义'] || '',
          example: row['例句'] || '',
          usageNote: row['使用说明'] || '',
          synonyms: row['同义词'] ? row['同义词'].split(/[;,，；]/).map(s => s.trim()).filter(Boolean) : [],
          tags: row['标签'] ? row['标签'].split(/[;,，；]/).map(s => s.trim()).filter(Boolean) : []
        };
        
        const normalized = termData.sourceTerm.toLowerCase().trim();
        const query = {
          scope,
          sourceTermNormalized: normalized,
          'sourceLanguage.code': sourceLangCode
        };
        if (scope === 'project') query.project = project;
        
        const existing = await Term.findOne(query);
        
        if (existing) {
          existing.set({ ...termData, updatedBy: req.user._id });
          await existing.save();
          await invalidateTermsCache(scope, project, sourceLangCode);
          results.updated++;
        } else {
          const term = new Term({
            ...termData,
            scope,
            project: scope === 'project' ? project : null,
            createdBy: req.user._id,
            updatedBy: req.user._id
          });
          await term.save();
          await invalidateTermsCache(scope, project, sourceLangCode);
          results.created++;
        }
      } catch (err) {
        results.failed++;
        results.errors.push({ row: i + 2, error: err.message });
      }
    }
    
    logger.info(`Import terms from Excel: ${results.created} created, ${results.updated} updated by ${req.user.username}`);
    
    return successResponse(res, results, '导入完成');
  } catch (err) {
    next(err);
  }
}

async function exportToTBX(req, res, next) {
  try {
    const { scope, projectId, sourceLang } = req.query;
    
    const query = {};
    if (scope) query.scope = scope;
    if (projectId) query.project = projectId;
    if (sourceLang) query['sourceLanguage.code'] = sourceLang.toUpperCase();
    
    const terms = await Term.find(query).lean();
    
    const termsInTbx = terms.map(term => {
      const langSec = {
        '$': { 'xml:lang': term.sourceLanguage.code.toLowerCase() },
        tig: [{
          term: [term.sourceTerm],
          ...(term.partOfSpeech ? { termNote: [{ '$': { type: 'partOfSpeech' }, _: term.partOfSpeech }] } : {}),
          ...(term.definition ? { descrip: [{ '$': { type: 'definition' }, _: term.definition }] } : {}),
          ...(term.example ? { descrip: [{ '$': { type: 'example' }, _: term.example }] } : {}),
          ...(term.forbidden ? { termNote: [{ '$': { type: 'admin' }, _: 'forbidden' }] } : {})
        }]
      };
      
      const trans = term.translations.map(tr => ({
        '$': { 'xml:lang': tr.language.code.toLowerCase() },
        tig: [{
          term: [tr.text],
          ...(tr.status ? { termNote: [{ '$': { type: 'status' }, _: tr.status }] } : {})
        }]
      }));
      
      return {
        '$': { id: term._id.toString() },
        langSec: [langSec, ...trans],
        ...(term.domain && term.domain.length > 0 ? { 
          descrip: [{ '$': { type: 'subjectField' }, _: term.domain.join('; ') }] 
        } : {})
      };
    });
    
    const tbxObject = {
      '?xml': { '$': { version: '1.0', encoding: 'UTF-8' } },
      martif: {
        '$': { type: 'TBX' },
        header: [{
          fileDesc: [{
            titleStmt: [{ title: ['术语库导出'] }],
            sourceDesc: [{ p: ['Translation Platform Termbase Export'] }]
          }],
          encodingDesc: [{
            p: ['UTF-8 encoded']
          }]
        }],
        text: [{
          body: [{ termEntry: termsInTbx }]
        }]
      }
    };
    
    const builder = new Builder({
      xmldec: { version: '1.0', encoding: 'UTF-8', standalone: true },
      renderOpts: { pretty: true, indent: '  ', newline: '\n' }
    });
    
    const xml = builder.buildObject(tbxObject);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    
    res.setHeader('Content-Type', 'application/xml');
    res.setHeader('Content-Disposition', `attachment; filename=termbase_export_${timestamp}.tbx`);
    
    return res.send(xml);
  } catch (err) {
    next(err);
  }
}

async function importFromTBX(req, res, next) {
  try {
    if (!req.file) {
      throw new ValidationError('请上传TBX文件');
    }
    
    const { scope = 'global', project = null } = req.body;
    
    const xmlContent = require('fs').readFileSync(req.file.path, 'utf-8');
    const parsed = await parseStringPromise(xmlContent, { explicitArray: false, ignoreAttrs: false });
    
    const termEntries = parsed.martif?.text?.body?.termEntry || [];
    const entries = Array.isArray(termEntries) ? termEntries : [termEntries];
    
    const results = { created: 0, updated: 0, failed: 0, errors: [] };
    
    for (let i = 0; i < entries.length; i++) {
      try {
        const entry = entries[i];
        const langSecs = Array.isArray(entry.langSec) ? entry.langSec : [entry.langSec];
        
        if (langSecs.length < 2) {
          throw new Error('至少需要源语言和一个目标语言');
        }
        
        const sourceLangSec = langSecs[0];
        const sourceLangCode = (sourceLangSec['$']?.['xml:lang'] || 'EN').toUpperCase();
        const sourceTig = sourceLangSec.tig || sourceLangSec.ntig;
        const sourceTerm = Array.isArray(sourceTig.term) ? sourceTig.term[0] : sourceTig.term;
        
        if (!sourceTerm) {
          throw new Error('缺少源术语');
        }
        
        const translations = [];
        
        for (let j = 1; j < langSecs.length; j++) {
          const targetLangSec = langSecs[j];
          const targetLangCode = (targetLangSec['$']?.['xml:lang'] || '').toUpperCase();
          const targetTig = targetLangSec.tig || targetLangSec.ntig;
          const targetTerm = Array.isArray(targetTig.term) ? targetTig.term[0] : targetTig.term;
          
          if (targetLangCode && targetTerm) {
            let status = 'preferred';
            const termNotes = targetTig.termNote;
            if (termNotes) {
              const notes = Array.isArray(termNotes) ? termNotes : [termNotes];
              notes.forEach(note => {
                if (note['$']?.type === 'status' && note._) {
                  status = note._;
                }
              });
            }
            
            translations.push({
              language: { code: targetLangCode, name: targetLangCode },
              text: targetTerm,
              status
            });
          }
        }
        
        if (translations.length === 0) {
          throw new Error('未找到有效目标术语');
        }
        
        let partOfSpeech = 'other';
        let definition = '';
        let example = '';
        let domain = [];
        let forbidden = false;
        
        const sourceNotes = sourceTig.termNote;
        if (sourceNotes) {
          const notes = Array.isArray(sourceNotes) ? sourceNotes : [sourceNotes];
          notes.forEach(note => {
            if (note['$']?.type === 'partOfSpeech' && note._) {
              partOfSpeech = note._;
            }
            if (note['$']?.type === 'admin' && note._ === 'forbidden') {
              forbidden = true;
            }
          });
        }
        
        const descrips = entry.descrip || sourceTig.descrip;
        if (descrips) {
          const descs = Array.isArray(descrips) ? descrips : [descrips];
          descs.forEach(desc => {
            if (desc['$']?.type === 'definition' && desc._) {
              definition = desc._;
            }
            if (desc['$']?.type === 'example' && desc._) {
              example = desc._;
            }
            if (desc['$']?.type === 'subjectField' && desc._) {
              domain = desc._.split(/[;,，；]/).map(s => s.trim()).filter(Boolean);
            }
          });
        }
        
        const termData = {
          sourceTerm: sourceTerm.toString().trim(),
          sourceLanguage: { code: sourceLangCode, name: sourceLangCode },
          translations,
          partOfSpeech,
          domain,
          definition,
          example,
          forbidden
        };
        
        const normalized = termData.sourceTerm.toLowerCase().trim();
        const query = {
          scope,
          sourceTermNormalized: normalized,
          'sourceLanguage.code': sourceLangCode
        };
        if (scope === 'project') query.project = project;
        
        const existing = await Term.findOne(query);
        
        if (existing) {
          existing.set({ ...termData, updatedBy: req.user._id });
          await existing.save();
          await invalidateTermsCache(scope, project, sourceLangCode);
          results.updated++;
        } else {
          const term = new Term({
            ...termData,
            scope,
            project: scope === 'project' ? project : null,
            createdBy: req.user._id,
            updatedBy: req.user._id
          });
          await term.save();
          await invalidateTermsCache(scope, project, sourceLangCode);
          results.created++;
        }
      } catch (err) {
        results.failed++;
        results.errors.push({ entry: i + 1, error: err.message });
      }
    }
    
    logger.info(`Import terms from TBX: ${results.created} created, ${results.updated} updated by ${req.user.username}`);
    
    return successResponse(res, results, 'TBX导入完成');
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createTerm,
  listTerms,
  getTerm,
  updateTerm,
  deleteTerm,
  matchTerms,
  batchCreateTerms,
  exportToExcel,
  importFromExcel,
  exportToTBX,
  importFromTBX
};
