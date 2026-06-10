const mongoose = require('mongoose');

const { Schema } = mongoose;

const translationMemorySchema = new Schema({
  scope: {
    type: String,
    enum: ['global', 'project'],
    default: 'global',
    required: true,
    index: true
  },
  project: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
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
    required: true,
    index: true
  },
  sourceTextNormalized: {
    type: String,
    trim: true
  },
  targetText: {
    type: String,
    required: true,
    trim: true
  },
  sourceUnit: {
    type: Schema.Types.ObjectId,
    ref: 'TranslationUnit'
  },
  originalProject: {
    type: Schema.Types.ObjectId,
    ref: 'Project'
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  reviewedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  domain: {
    type: String,
    index: true
  },
  wordCount: {
    type: Number,
    default: 0
  },
  usageCount: {
    type: Number,
    default: 0,
    index: true
  },
  quality: {
    type: Number,
    min: 0,
    max: 100,
    default: 100
  },
  isVerified: {
    type: Boolean,
    default: true,
    index: true
  }
}, {
  timestamps: true
});

translationMemorySchema.index({
  scope: 1,
  sourceLanguage: 1,
  targetLanguage: 1
});

translationMemorySchema.index({
  scope: 1,
  sourceLanguage: 1,
  targetLanguage: 1,
  sourceTextHash: 1
}, { unique: false });

translationMemorySchema.index({ project: 1, isVerified: 1 });

translationMemorySchema.pre('save', function(next) {
  if (this.sourceText && this.isModified('sourceText')) {
    const crypto = require('crypto');
    this.sourceTextHash = crypto.createHash('sha1').update(this.sourceText.trim()).digest('hex');
    this.sourceTextNormalized = this.sourceText.toLowerCase().trim();
    if (!this.wordCount) {
      this.wordCount = this.sourceText.trim().split(/\s+/).filter(w => w.length > 0).length;
    }
  }
  next();
});

module.exports = mongoose.model('TranslationMemory', translationMemorySchema);
