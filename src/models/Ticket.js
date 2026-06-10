const mongoose = require('mongoose');
const config = require('../config');

const { Schema } = mongoose;

const ticketCommentSchema = new Schema({
  commenter: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  content: {
    type: String,
    required: true,
    maxlength: 2000
  },
  attachments: [{
    type: String
  }],
  createdAt: {
    type: Date,
    default: Date.now
  }
}, { _id: true });

const ticketSchema = new Schema({
  project: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
    required: true,
    index: true
  },
  translationUnit: {
    type: Schema.Types.ObjectId,
    ref: 'TranslationUnit',
    required: true,
    index: true
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  description: {
    type: String,
    required: true,
    maxlength: 2000
  },
  type: {
    type: String,
    enum: ['translation_error', 'term_conflict', 'style_issue', 'context_missing', 'other'],
    default: 'other'
  },
  priority: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  status: {
    type: String,
    enum: Object.values(config.ticketStatus),
    default: config.ticketStatus.OPEN,
    index: true
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  client: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  originalReviewer: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  assignee: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true
  },
  assignedAt: {
    type: Date
  },
  resolvedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  resolvedAt: {
    type: Date
  },
  resolution: {
    type: String,
    maxlength: 2000
  },
  attachments: [{
    type: String
  }],
  comments: {
    type: [ticketCommentSchema],
    default: []
  },
  dueDate: {
    type: Date,
    index: true
  },
  tags: {
    type: [String],
    default: []
  }
}, {
  timestamps: true
});

ticketSchema.index({ project: 1, status: 1 });
ticketSchema.index({ originalReviewer: 1, status: 1 });
ticketSchema.index({ createdBy: 1, created_at: -1 });

module.exports = mongoose.model('Ticket', ticketSchema);
