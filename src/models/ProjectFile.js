const mongoose = require('mongoose');

const { Schema } = mongoose;

const projectFileSchema = new Schema({
  project: {
    type: Schema.Types.ObjectId,
    ref: 'Project',
    required: true,
    index: true
  },
  filename: {
    type: String,
    required: true
  },
  originalName: {
    type: String,
    required: true
  },
  mimeType: {
    type: String
  },
  extension: {
    type: String,
    required: true
  },
  fileSize: {
    type: Number,
    required: true
  },
  storagePath: {
    type: String,
    required: true
  },
  format: {
    type: String,
    enum: ['word', 'excel', 'markdown', 'html', 'json', 'po', 'srt', 'text', 'other'],
    default: 'other'
  },
  status: {
    type: String,
    enum: ['uploading', 'parsing', 'parsed', 'failed'],
    default: 'uploading'
  },
  parseError: {
    type: String
  },
  parsedUnitCount: {
    type: Number,
    default: 0
  },
  wordCount: {
    type: Number,
    default: 0
  },
  uploadedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

projectFileSchema.index({ project: 1, status: 1 });

module.exports = mongoose.model('ProjectFile', projectFileSchema);
