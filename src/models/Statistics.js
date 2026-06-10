const mongoose = require('mongoose');

const { Schema } = mongoose;

const translatorMonthlyStatSchema = new Schema({
  translator: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  project: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
    index: true
  },
  languagePair: {
    source: String,
    target: String
  },
  year: {
    type: Number,
    required: true
  },
  month: {
    type: Number,
    required: true,
    min: 1,
    max: 12
  },
  totalUnits: {
    type: Number,
    default: 0
  },
  totalWords: {
    type: Number,
    default: 0
  },
  passedReview: {
    type: Number,
    default: 0
  },
  rejectedReview: {
    type: Number,
    default: 0
  },
  reviewPassRate: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  totalModifications: {
    type: Number,
    default: 0
  },
  totalSegmentsReviewed: {
    type: Number,
    default: 0
  },
  averageModificationRate: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  overdueUnits: {
    type: Number,
    default: 0
  },
  overdueRate: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  averageQualityScore: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  qualityRanking: {
    type: Number,
    default: null
  },
  tmUsageCount: {
    type: Number,
    default: 0
  },
  termComplianceCount: {
    type: Number,
    default: 0
  },
  termViolationCount: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

translatorMonthlyStatSchema.index({ translator: 1, year: 1, month: 1 }, { unique: true });
translatorMonthlyStatSchema.index({ translator: 1, project: 1, year: 1, month: 1 });

const projectDailyProgressSchema = new Schema({
  project: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
    required: true,
    index: true
  },
  date: {
    type: Date,
    required: true,
    index: true
  },
  targetLanguage: {
    code: String,
    name: String
  },
  unitsCompleted: {
    type: Number,
    default: 0
  },
  wordsCompleted: {
    type: Number,
    default: 0
  },
  unitsReviewed: {
    type: Number,
    default: 0
  },
  wordsReviewed: {
    type: Number,
    default: 0
  },
  translatorsActive: {
    type: Number,
    default: 0
  },
  reviewersActive: {
    type: Number,
    default: 0
  },
  cumulativeProgress: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  }
}, {
  timestamps: true
});

projectDailyProgressSchema.index({ project: 1, date: 1, 'targetLanguage.code': 1 }, { unique: true });

module.exports = {
  TranslatorMonthlyStat: mongoose.model('TranslatorMonthlyStat', translatorMonthlyStatSchema),
  ProjectDailyProgress: mongoose.model('ProjectDailyProgress', projectDailyProgressSchema)
};
