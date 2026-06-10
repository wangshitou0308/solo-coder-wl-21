const mongoose = require('mongoose');
const config = require('../config');

const { Schema } = mongoose;

const projectSchema = new Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200,
    index: true
  },
  code: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
    minlength: 2,
    maxlength: 20,
    index: true
  },
  description: {
    type: String,
    default: '',
    maxlength: 1000
  },
  sourceLanguage: {
    code: {
      type: String,
      required: true,
      uppercase: true,
      maxlength: 10
    },
    name: {
      type: String,
      required: true
    }
  },
  targetLanguages: [{
    code: {
      type: String,
      required: true,
      uppercase: true,
      maxlength: 10
    },
    name: {
      type: String,
      required: true
    },
    progress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    completedUnits: {
      type: Number,
      default: 0
    },
    totalUnits: {
      type: Number,
      default: 0
    }
  }],
  domain: {
    type: String,
    default: 'general'
  },
  client: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  projectManager: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  assignedTranslators: [{
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  }],
  assignedReviewers: [{
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  }],
  status: {
    type: String,
    enum: Object.values(config.projectStatus),
    default: config.projectStatus.DRAFT,
    index: true
  },
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  deadline: {
    type: Date,
    index: true
  },
  startDate: {
    type: Date
  },
  completionDate: {
    type: Date
  },
  wordCount: {
    type: Number,
    default: 0
  },
  unitCount: {
    type: Number,
    default: 0
  },
  useGlossary: {
    type: Boolean,
    default: true
  },
  useTranslationMemory: {
    type: Boolean,
    default: true
  },
  tmMatchThreshold: {
    type: Number,
    default: config.translationMemory.matchThreshold,
    min: 0,
    max: 1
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
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

projectSchema.virtual('progress').get(function() {
  if (this.targetLanguages.length === 0) return 0;
  const sum = this.targetLanguages.reduce((acc, lang) => acc + (lang.progress || 0), 0);
  return Math.round(sum / this.targetLanguages.length);
});

projectSchema.index({ client: 1, projectManager: 1 });
projectSchema.index({ status: 1, priority: 1, deadline: 1 });

module.exports = mongoose.model('Project', projectSchema);
