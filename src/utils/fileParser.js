const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { parseString } = require('xml2js');
const gettextParser = require('gettext-parser');
const subtitle = require('subtitle');
const logger = require('./logger');

function detectFormat(filename) {
  const ext = path.extname(filename).toLowerCase();
  const formatMap = {
    '.doc': 'word', '.docx': 'word',
    '.xls': 'excel', '.xlsx': 'excel',
    '.md': 'markdown', '.markdown': 'markdown',
    '.html': 'html', '.htm': 'html',
    '.json': 'json',
    '.po': 'po', '.pot': 'po',
    '.srt': 'srt',
    '.txt': 'text'
  };
  return formatMap[ext] || 'other';
}

function splitTextIntoSegments(text, minLength = 1, maxLength = 500) {
  if (!text || !text.trim()) return [];
  
  const segments = [];
  const paragraphRegex = /\n\s*\n/g;
  const paragraphs = text.split(paragraphRegex).filter(p => p.trim());
  
  let segmentIndex = 0;
  
  paragraphs.forEach((paragraph, pIndex) => {
    const sentenceRegex = /(?<=[.!?。！？])\s+|(?<=[\n\r])/g;
    const sentences = paragraph.split(sentenceRegex);
    let currentSegment = '';
    
    sentences.forEach((sentence, sIndex) => {
      const trimmed = sentence.trim();
      if (!trimmed) return;
      
      if (currentSegment.length + trimmed.length + 1 <= maxLength) {
        currentSegment = currentSegment ? `${currentSegment} ${trimmed}` : trimmed;
      } else {
        if (currentSegment.length >= minLength) {
          segments.push({
            id: `seg_${segmentIndex}`,
            index: segmentIndex++,
            text: currentSegment.trim(),
            context: {
              paragraphIndex: pIndex,
              sentenceIndex: sIndex
            }
          });
        }
        currentSegment = trimmed;
      }
    });
    
    if (currentSegment && currentSegment.length >= minLength) {
      segments.push({
        id: `seg_${segmentIndex}`,
        index: segmentIndex++,
        text: currentSegment.trim(),
        context: {
          paragraphIndex: pIndex
        }
      });
    }
  });
  
  return segments;
}

function parseTextFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return splitTextIntoSegments(content);
  } catch (error) {
    logger.error(`Error parsing text file ${filePath}:`, error);
    throw error;
  }
}

function parseMarkdownFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const segments = [];
    let segmentIndex = 0;
    
    const blockRegex = /(#{1,6}\s.*\n+|```[\s\S]*?```\n+|>\s.*\n+|[-*+]\s.*\n+|\d+\.\s.*\n+|[\s\S]*?\n\n)/g;
    const blocks = content.match(blockRegex) || [content];
    
    blocks.forEach((block, blockIndex) => {
      const trimmed = block.trim();
      if (!trimmed) return;
      
      if (trimmed.startsWith('```')) {
        segments.push({
          id: `seg_${segmentIndex}`,
          index: segmentIndex++,
          text: trimmed,
          context: {
            blockIndex,
            blockType: 'code'
          }
        });
      } else {
        const textSegments = splitTextIntoSegments(trimmed);
        textSegments.forEach(seg => {
          seg.context = { ...seg.context, blockIndex };
          segments.push({ ...seg, id: `seg_${segmentIndex}`, index: segmentIndex++ });
        });
      }
    });
    
    return segments.length > 0 ? segments : splitTextIntoSegments(content);
  } catch (error) {
    logger.error(`Error parsing markdown file ${filePath}:`, error);
    return parseTextFile(filePath);
  }
}

function parseHtmlFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf-8');
    
    content = content.replace(/<script[\s\S]*?<\/script>/gi, '');
    content = content.replace(/<style[\s\S]*?<\/style>/gi, '');
    content = content.replace(/<!--[\s\S]*?-->/g, '');
    content = content.replace(/<br\s*\/?>/gi, '\n');
    content = content.replace(/<\/p>|<\/div>|<\/h[1-6]>|<\/li>|<\/td>|<\/tr>/gi, '\n\n');
    content = content.replace(/<li>/gi, '• ');
    content = content.replace(/<[^>]+>/g, '');
    content = content.replace(/&nbsp;/g, ' ');
    content = content.replace(/&amp;/g, '&');
    content = content.replace(/&lt;/g, '<');
    content = content.replace(/&gt;/g, '>');
    content = content.replace(/&quot;/g, '"');
    content = content.replace(/&#39;/g, "'");
    content = content.replace(/[ \t]+/g, ' ');
    content = content.replace(/\n{3,}/g, '\n\n');
    
    return splitTextIntoSegments(content.trim());
  } catch (error) {
    logger.error(`Error parsing HTML file ${filePath}:`, error);
    return parseTextFile(filePath);
  }
}

function parseExcelFile(filePath) {
  try {
    const workbook = XLSX.readFile(filePath);
    const segments = [];
    let segmentIndex = 0;
    
    workbook.SheetNames.forEach(sheetName => {
      const worksheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
      
      const headers = jsonData[0] || [];
      const sourceColIndex = headers.findIndex(h => 
        typeof h === 'string' && /source|源|原文|text|内容/i.test(h)
      );
      const actualSourceIndex = sourceColIndex >= 0 ? sourceColIndex : 0;
      
      jsonData.slice(1).forEach((row, rowIndex) => {
        row.forEach((cell, colIndex) => {
          if (typeof cell === 'string' && cell.trim()) {
            const cellSegments = splitTextIntoSegments(cell.trim());
            cellSegments.forEach(seg => {
              segments.push({
                id: `seg_${segmentIndex}`,
                index: segmentIndex++,
                text: seg.text,
                context: {
                  sheetName,
                  row: rowIndex + 2,
                  column: colIndex + 1,
                  columnHeader: headers[colIndex] || `Column_${colIndex + 1}`,
                  isSourceColumn: colIndex === actualSourceIndex
                }
              });
            });
          }
        });
      });
    });
    
    return segments;
  } catch (error) {
    logger.error(`Error parsing Excel file ${filePath}:`, error);
    throw error;
  }
}

function parseJsonFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const data = JSON.parse(content);
    const segments = [];
    let segmentIndex = 0;
    
    function extractStrings(obj, path = '') {
      if (obj === null || obj === undefined) return;
      
      if (typeof obj === 'string') {
        if (obj.trim()) {
          const textSegments = splitTextIntoSegments(obj.trim());
          textSegments.forEach(seg => {
            segments.push({
              id: `seg_${segmentIndex}`,
              index: segmentIndex++,
              text: seg.text,
              context: {
                jsonPath: path
              }
            });
          });
        }
      } else if (Array.isArray(obj)) {
        obj.forEach((item, index) => {
          extractStrings(item, `${path}[${index}]`);
        });
      } else if (typeof obj === 'object') {
        Object.keys(obj).forEach(key => {
          extractStrings(obj[key], path ? `${path}.${key}` : key);
        });
      }
    }
    
    extractStrings(data);
    
    return segments;
  } catch (error) {
    logger.error(`Error parsing JSON file ${filePath}:`, error);
    throw error;
  }
}

function parsePoFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const parsed = gettextParser.po.parse(content);
    const segments = [];
    let segmentIndex = 0;
    
    const translations = parsed.translations[''] || {};
    
    Object.keys(translations).forEach(msgid => {
      const entry = translations[msgid];
      if (!entry.msgid || !entry.msgid.trim()) return;
      
      segments.push({
        id: `seg_${segmentIndex}`,
        index: segmentIndex++,
        text: entry.msgid,
        context: {
          msgctxt: entry.msgctxt || '',
          comments: entry.comments || {},
          references: entry.comments && entry.comments.reference ? entry.comments.reference.split('\n') : []
        },
        existingTranslation: entry.msgstr ? entry.msgstr.join('') : null
      });
    });
    
    return segments;
  } catch (error) {
    logger.error(`Error parsing PO/POT file ${filePath}:`, error);
    throw error;
  }
}

function parseSrtFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const cues = subtitle.parse(content);
    const segments = [];
    let segmentIndex = 0;
    
    cues.forEach(cue => {
      if (cue.text && cue.text.trim()) {
        segments.push({
          id: `seg_${segmentIndex}`,
          index: segmentIndex++,
          text: cue.text.trim(),
          context: {
            cueNumber: cue.index || segmentIndex,
            start: cue.start,
            end: cue.end,
            startTime: formatTimestamp(cue.start),
            endTime: formatTimestamp(cue.end)
          }
        });
      }
    });
    
    return segments;
  } catch (error) {
    logger.error(`Error parsing SRT file ${filePath}:`, error);
    throw error;
  }
}

function formatTimestamp(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const milliseconds = ms % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(milliseconds).padStart(3, '0')}`;
}

function parseWordFile(filePath) {
  return parseTextFile(filePath);
}

async function parseFile(filePath, filename) {
  const format = detectFormat(filename);
  const parserMap = {
    'word': parseWordFile,
    'excel': parseExcelFile,
    'markdown': parseMarkdownFile,
    'html': parseHtmlFile,
    'json': parseJsonFile,
    'po': parsePoFile,
    'srt': parseSrtFile,
    'text': parseTextFile,
    'other': parseTextFile
  };
  
  const parser = parserMap[format] || parseTextFile;
  const segments = await Promise.resolve(parser(filePath));
  
  return {
    format,
    segmentCount: segments.length,
    totalWords: segments.reduce((sum, s) => sum + (s.text.trim().split(/\s+/).filter(w => w).length || 0), 0),
    segments
  };
}

module.exports = {
  detectFormat,
  parseFile,
  parseTextFile,
  parseMarkdownFile,
  parseHtmlFile,
  parseExcelFile,
  parseJsonFile,
  parsePoFile,
  parseSrtFile,
  parseWordFile,
  splitTextIntoSegments
};
