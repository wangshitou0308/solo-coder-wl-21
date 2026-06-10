const Term = require('../models/Term');
const redis = require('../db/redis');
const logger = require('../utils/logger');

function normalizeText(text) {
  return text.toLowerCase().trim();
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function getTermsFromCache(scope, projectId, sourceLang) {
  const cacheKey = `terms:${scope}:${projectId || 'global'}:${sourceLang}`;
  const cached = await redis.get(cacheKey);
  
  if (cached) {
    return cached;
  }
  
  const query = {
    scope,
    'sourceLanguage.code': sourceLang.toUpperCase()
  };
  
  if (scope === 'project' && projectId) {
    query.project = projectId;
  }
  
  const terms = await Term.find(query).lean();
  
  await redis.set(cacheKey, terms, 1800);
  
  return terms;
}

async function invalidateTermsCache(scope, projectId, sourceLang) {
  const cacheKey = `terms:${scope}:${projectId || 'global'}:${sourceLang}`;
  await redis.del(cacheKey);
}

async function matchTermsInText(text, sourceLang, projectId = null, targetLang = null) {
  if (!text || !text.trim()) return [];
  
  const normalizedText = normalizeText(text);
  const matched = [];
  
  try {
    const globalTerms = await getTermsFromCache('global', null, sourceLang);
    const projectTerms = projectId ? await getTermsFromCache('project', projectId, sourceLang) : [];
    
    const allTerms = [...globalTerms, ...projectTerms];
    
    for (const term of allTerms) {
      const pattern = escapeRegExp(term.sourceTerm);
      const regex = term.caseSensitive 
        ? new RegExp(`\\b${pattern}\\b`, 'g')
        : new RegExp(`\\b${pattern}\\b`, 'gi');
      
      const positions = [];
      let match;
      
      while ((match = regex.exec(text)) !== null) {
        positions.push({
          start: match.index,
          end: match.index + match[0].length
        });
      }
      
      if (positions.length > 0) {
        let targetTranslation = '';
        if (targetLang) {
          const tr = term.translations.find(t => 
            t.language.code.toUpperCase() === targetLang.toUpperCase()
          );
          if (tr) {
            targetTranslation = tr.text;
          }
        } else if (term.translations.length > 0) {
          targetTranslation = term.translations[0].text;
        }
        
        matched.push({
          term: term._id,
          sourceTerm: term.sourceTerm,
          targetTranslation,
          forbidden: term.forbidden || 
            (term.translations.some(t => 
              t.language.code.toUpperCase() === targetLang.toUpperCase() && 
              t.status === 'forbidden'
            )),
          positions,
          definition: term.definition,
          usageNote: term.usageNote,
          partOfSpeech: term.partOfSpeech
        });
      }
    }
    
    return matched.sort((a, b) => {
      if (a.forbidden && !b.forbidden) return -1;
      if (!a.forbidden && b.forbidden) return 1;
      return b.positions.length - a.positions.length;
    });
    
  } catch (error) {
    logger.error('Error matching terms:', error);
    return [];
  }
}

function checkTermCompliance(targetText, matchedTerms, targetLang) {
  const issues = [];
  const normalizedTarget = normalizeText(targetText);
  
  for (const match of matchedTerms) {
    if (match.forbidden && match.targetTranslation) {
      const forbiddenPattern = escapeRegExp(match.targetTranslation);
      const forbiddenRegex = new RegExp(`\\b${forbiddenPattern}\\b`, 'gi');
      
      if (forbiddenRegex.test(targetText)) {
        issues.push({
          type: 'forbidden_term_used',
          term: match.sourceTerm,
          forbiddenTranslation: match.targetTranslation,
          message: `使用了禁用译法: ${match.targetTranslation}`
        });
      }
    } else if (match.targetTranslation && !match.forbidden) {
      const preferredPattern = escapeRegExp(match.targetTranslation);
      const preferredRegex = new RegExp(`\\b${preferredPattern}\\b`, 'gi');
      
      if (!preferredRegex.test(targetText)) {
        const sourcePattern = escapeRegExp(match.sourceTerm);
        const sourceRegex = term.caseSensitive 
          ? new RegExp(`\\b${sourcePattern}\\b`, 'g')
          : new RegExp(`\\b${sourcePattern}\\b`, 'gi');
        
        if (sourceRegex.test(targetText)) {
          issues.push({
            type: 'term_missed',
            term: match.sourceTerm,
            preferredTranslation: match.targetTranslation,
            message: `术语 "${match.sourceTerm}" 建议译法: ${match.targetTranslation}`
          });
        }
      }
    }
  }
  
  return issues;
}

module.exports = {
  matchTermsInText,
  checkTermCompliance,
  getTermsFromCache,
  invalidateTermsCache,
  normalizeText
};
