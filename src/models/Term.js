const mongoose = require('mongoose');

const { Schema } = mongoose;

const translationSchema = new Schema({
  language: {
    code: { type: String, required: true, uppercase: true },
    name: { type: String, required: true }
  },
  text: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  status: {
    type: String,
    enum: ['preferred', 'allowed', 'deprecated', 'forbidden'],
    default: 'preferred'
  }
}, { _id: false });

const termSchema = new Schema({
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
  sourceTerm: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  sourceTermNormalized: {
    type: String,
    trim: true,
    index: true
  },
  sourceLanguage: {
    code: { type: String, required: true, uppercase: true },
    name: { type: String, required: true }
  },
  translations: {
    type: [translationSchema],
    default: []
  },
  partOfSpeech: {
    type: String,
    enum: ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'other'],
    default: 'other'
  },
  domain: {
    type: [String],
    default: [],
    index: true
  },
  caseSensitive: {
    type: Boolean,
    default: false
  },
  forbidden: {
    type: Boolean,
    default: false,
    index: true
  },
  forbiddenReason: {
    type: String,
    default: ''
  },
  definition: {
    type: String,
    default: ''
  },
  example: {
    type: String,
    default: ''
  },
  usageNote: {
    type: String,
    default: ''
  },
  synonyms: {
    type: [String],
    default: []
  },
  tags: {
    type: [String],
    default: [],
    index: true
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  updatedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

termSchema.index({ scope: 1, project: 1, sourceLanguage: 1 });
termSchema.index({ scope: 1, forbidden: 1 });

termSchema.pre('save', function(next) {
  if (this.sourceTerm && this.isModified('sourceTerm')) {
    this.sourceTermNormalized = this.sourceTerm.toLowerCase().trim();
  }
  next();
});

module.exports = mongoose.model('Term', termSchema);
