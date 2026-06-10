const stringSimilarity = require('string-similarity');
const TranslationMemory = require('../models/TranslationMemory');
const redis = require('../db/redis');
const config = require('../config');
const logger = require('../utils/logger');

function normalizeText(text) {
  if (!text) return '';
  return text.toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?'"()\[\]{}]/g, ' ')
    .trim();
}

async function getTMCacheKey(scope, projectId, sourceLang, targetLang) {
  return `tm:${scope}:${projectId || 'global'}:${sourceLang}:${targetLang}`;
}

async function getMemoryEntries(sourceLang, targetLang, projectId = null, threshold = null) {
  const cacheKey = await getTMCacheKey('global', null, sourceLang, targetLang);
  const projectCacheKey = projectId ? await getTMCacheKey('project', projectId, sourceLang, targetLang) : null;
  
  let globalEntries = await redis.get(cacheKey);
  let projectEntries = projectCacheKey ? await redis.get(projectCacheKey) : null;
  
  if (!globalEntries) {
    globalEntries = await TranslationMemory.find({
      scope: 'global',
      'sourceLanguage.code': sourceLang.toUpperCase(),
      'targetLanguage.code': targetLang.toUpperCase(),
      isVerified: true
    }).lean();
    
    await redis.set(cacheKey, globalEntries, 3600);
  }
  
  if (projectId && !projectEntries) {
    projectEntries = await TranslationMemory.find({
      scope: 'project',
      project: projectId,
      'sourceLanguage.code': sourceLang.toUpperCase(),
      'targetLanguage.code': targetLang.toUpperCase(),
      isVerified: true
    }).lean();
    
    await redis.set(projectCacheKey, projectEntries, 3600);
  }
  
  return [...(globalEntries || []), ...(projectEntries || [])];
}

async function invalidateTMCache(sourceLang, targetLang, projectId = null) {
  const globalKey = await getTMCacheKey('global', null, sourceLang, targetLang);
  await redis.del(globalKey);
  
  if (projectId) {
    const projectKey = await getTMCacheKey('project', projectId, sourceLang, targetLang);
    await redis.del(projectKey);
  }
}

async function findExactMatch(sourceText, sourceLang, targetLang, projectId = null) {
  if (!sourceText || !sourceText.trim()) return null;
  
  const crypto = require('crypto');
  const hash = crypto.createHash('sha1').update(sourceText.trim()).digest('hex');
  
  const query = {
    sourceTextHash: hash,
    'sourceLanguage.code': sourceLang.toUpperCase(),
    'targetLanguage.code': targetLang.toUpperCase(),
    isVerified: true
  };
  
  const [exactGlobal, exactProject] = await Promise.all([
    TranslationMemory.findOne({ ...query, scope: 'global' }).sort({ usageCount: -1 }).lean(),
    projectId ? TranslationMemory.findOne({ ...query, scope: 'project', project: projectId }).lean() : Promise.resolve(null)
  ]);
  
  const match = exactProject || exactGlobal;
  
  if (match) {
    await TranslationMemory.findByIdAndUpdate(match._id, { $inc: { usageCount: 1 } });
    return {
      ...match,
      similarity: 1.0,
      matchType: 'exact'
    };
  }
  
  return null;
}

async function findSimilarMatches(sourceText, sourceLang, targetLang, projectId = null, threshold = null, limit = 5) {
  if (!sourceText || !sourceText.trim()) return [];
  
  const effectiveThreshold = threshold || config.translationMemory.matchThreshold;
  const normalizedSource = normalizeText(sourceText);
  
  const entries = await getMemoryEntries(sourceLang, targetLang, projectId, effectiveThreshold);
  
  if (entries.length === 0) return [];
  
  const candidates = entries.slice(0, 5000);
  
  const scoredEntries = [];
  
  for (const entry of candidates) {
    const normalizedEntry = entry.sourceTextNormalized || normalizeText(entry.sourceText);
    
    if (Math.abs(normalizedEntry.length - normalizedSource.length) / Math.max(normalizedEntry.length, normalizedSource.length, 1) > 0.5) {
      continue;
    }
    
    const similarity = stringSimilarity.compareTwoStrings(normalizedSource, normalizedEntry);
    
    if (similarity >= effectiveThreshold) {
      scoredEntries.push({
        memory: entry._id,
        sourceText: entry.sourceText,
        targetText: entry.targetText,
        similarity: parseFloat(similarity.toFixed(4)),
        matchType: similarity === 1.0 ? 'exact' : 'fuzzy',
        usageCount: entry.usageCount || 0,
        quality: entry.quality || 100,
        domain: entry.domain
      });
    }
  }
  
  scoredEntries.sort((a, b) => {
    if (b.similarity !== a.similarity) {
      return b.similarity - a.similarity;
    }
    if (b.quality !== a.quality) {
      return b.quality - a.quality;
    }
    return b.usageCount - a.usageCount;
  });
  
  const topMatches = scoredEntries.slice(0, limit);
  
  const updateIds = topMatches.filter(m => m.similarity >= 0.9).map(m => m.memory);
  if (updateIds.length > 0) {
    TranslationMemory.updateMany(
      { _id: { $in: updateIds } },
      { $inc: { usageCount: 1 } }
    ).catch(err => logger.warn('Failed to update TM usage count:', err));
  }
  
  return topMatches;
}

async function getBestMatch(sourceText, sourceLang, targetLang, projectId = null, threshold = null) {
  const exact = await findExactMatch(sourceText, sourceLang, targetLang, projectId);
  
  if (exact) return exact;
  
  const similar = await findSimilarMatches(sourceText, sourceLang, targetLang, projectId, threshold, 1);
  
  return similar.length > 0 ? similar[0] : null;
}

async function addToMemory(sourceText, targetText, sourceLang, targetLang, projectId = null, unitId = null, createdBy = null, reviewedBy = null, domain = null) {
  if (!sourceText || !sourceText.trim() || !targetText || !targetText.trim()) {
    return null;
  }
  
  const crypto = require('crypto');
  const sourceTextHash = crypto.createHash('sha1').update(sourceText.trim()).digest('hex');
  
  const query = {
    sourceTextHash,
    targetText: targetText.trim(),
    'sourceLanguage.code': sourceLang.toUpperCase(),
    'targetLanguage.code': targetLang.toUpperCase()
  };
  
  const existing = await TranslationMemory.findOne({
    ...query,
    $or: [
      { scope: 'global' },
      ...(projectId ? [{ scope: 'project', project: projectId }] : [])
    ]
  });
  
  if (existing) {
    existing.usageCount = (existing.usageCount || 0) + 1;
    await existing.save();
    await invalidateTMCache(sourceLang, targetLang, projectId);
    return existing;
  }
  
  const memory = new TranslationMemory({
    scope: projectId ? 'project' : 'global',
    project: projectId || null,
    sourceLanguage: { code: sourceLang.toUpperCase(), name: sourceLang },
    targetLanguage: { code: targetLang.toUpperCase(), name: targetLang },
    sourceText: sourceText.trim(),
    sourceTextHash,
    targetText: targetText.trim(),
    sourceUnit: unitId,
    originalProject: projectId,
    createdBy,
    reviewedBy,
    domain,
    wordCount: sourceText.trim().split(/\s+/).filter(w => w).length,
    usageCount: 1,
    quality: 100,
    isVerified: true
  });
  
  await memory.save();
  await invalidateTMCache(sourceLang, targetLang, projectId);
  
  logger.info(`Added to TM: ${sourceLang}->${targetLang}, scope: ${memory.scope}`);
  
  return memory;
}

module.exports = {
  findExactMatch,
  findSimilarMatches,
  getBestMatch,
  addToMemory,
  invalidateTMCache,
  normalizeText
};
