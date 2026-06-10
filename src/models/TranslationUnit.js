const mongoose = require('mongoose');
const config = require('../config');

const { Schema } = mongoose;

const revisionSchema = new Schema({
  translation: {
    type: String,
    required: true
  },
  modifiedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  modifiedAt: {
    type: Date,
    default: Date.now,
    required: true
  },
  changeType: {
    type: String,
    enum: ['translation', 'review', 'correction'],
    required: true
  },
  comment: {
    type: String
  }
}, { _id: true });

const termMatchSchema = new Schema({
  term: {
    type: Schema.Types.ObjectId,
    ref: 'Term',
    required: true
  },
  sourceTerm: {
    type: String,
    required: true
  },
  targetTranslation: {
    type: String,
    required: true
  },
  forbidden: {
    type: Boolean,
    default: false
  },
  positions: [{
    start: Number,
    end: Number
  }]
}, { _id: false });

const tmMatchSchema = new Schema({
  memory: {
    type: Schema.Types.ObjectId,
    ref: 'TranslationMemory',
    required: true
  },
  sourceText: {
    type: String,
    required: true
  },
  targetText: {
    type: String,
    required: true
  },
  similarity: {
    type: Number,
    required: true,
    min: 0,
    max: 1
  }
}, { _id: false });

const translationUnitSchema = new Schema({
  project: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
    required: true,
    index: true
  },
  file: {
    type: Schema.Types.ObjectId,
    ref: 'ProjectFile',
    required: true,
    index: true
  },
  segmentId: {
    type: String,
    required: true
  },
  segmentIndex: {
    type: Number,
    required: true,
    index: true
  },
  sourceLanguage: {
    code: { type: String, required: true, uppercase: true },
    name: { type: String, required: true }
  },
  targetLanguage: {
    code: { type: String, required: true, uppercase: true },
    name: { type: String, required: true }
  },
  sourceText: {
    type: String,
    required: true,
    trim: true,
    text: true
  },
  sourceTextHash: {
    type: String,
    index: true
  },
  targetText: {
    type: String,
    default: '',
    trim: true
  },
  context: {
    section: String,
    paragraphIndex: Number,
    lineStart: Number,
    lineEnd: Number,
    position: Number,
    previousSegment: String,
    nextSegment: String,
    metadata: Schema.Types.Mixed
  },
  status: {
    type: String,
    enum: Object.values(config.translationUnitStatus),
    default: config.translationUnitStatus.PENDING,
    required: true,
    index: true
  },
  wordCount: {
    type: Number,
    default: 0
  },
  assignedTranslator: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  assignedReviewer: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  claimedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  claimedAt: {
    type: Date
  },
  translatedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  translatedAt: {
    type: Date
  },
  reviewedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  reviewedAt: {
    type: Date
  },
  approvedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  approvedAt: {
    type: Date
  },
  deadline: {
    type: Date,
    index: true
  },
  reviewComment: {
    type: String
  },
  rejectionCount: {
    type: Number,
    default: 0
  },
  termMatches: {
    type: [termMatchSchema],
    default: []
  },
  tmMatches: {
    type: [tmMatchSchema],
    default: []
  },
  revisions: {
    type: [revisionSchema],
    default: []
  },
  qualityScore: {
    type: Number,
    min: 0,
    max: 100,
    default: null
  }
}, {
  timestamps: true
});

translationUnitSchema.index({ project: 1, targetLanguage: 1, status: 1 });
translationUnitSchema.index({ project: 1, assignedTranslator: 1, status: 1 });
translationUnitSchema.index({ project: 1, assignedReviewer: 1, status: 1 });
translationUnitSchema.index({ sourceLanguage: 1, targetLanguage: 1, status: 1 });

translationUnitSchema.pre('save', function(next) {
  if (this.sourceText && this.isModified('sourceText')) {
    const crypto = require('crypto');
    this.sourceTextHash = crypto.createHash('sha1').update(this.sourceText.trim()).digest('hex');
    if (!this.wordCount) {
      this.wordCount = this.sourceText.trim().split(/\s+/).filter(w => w.length > 0).length;
    }
  }
  next();
});

module.exports = mongoose.model('TranslationUnit', translationUnitSchema);
