const dotenv = require('dotenv');
const path = require('path');

dotenv.config();

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT, 10) || 3000,
  
  mongo: {
    uri: process.env.MONGO_URI || 'mongodb://localhost:27017/translation_platform',
    options: {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      maxPoolSize: 10
    }
  },
  
  redis: {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    password: process.env.REDIS_PASSWORD || undefined
  },
  
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-key',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  },
  
  upload: {
    dir: path.resolve(process.env.UPLOAD_DIR || './uploads'),
    maxSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 52428800,
    allowedExtensions: [
      '.doc', '.docx', '.xls', '.xlsx', '.md', '.markdown',
      '.html', '.htm', '.json', '.po', '.pot', '.srt', '.txt'
    ]
  },
  
  translationMemory: {
    matchThreshold: parseFloat(process.env.TM_MATCH_THRESHOLD) || 0.85
  },
  
  log: {
    level: process.env.LOG_LEVEL || 'info'
  },
  
  roles: {
    ADMIN: 'admin',
    PROJECT_MANAGER: 'project_manager',
    TRANSLATOR: 'translator',
    REVIEWER: 'reviewer',
    CLIENT: 'client'
  },
  
  translationUnitStatus: {
    PENDING: 'pending',
    ASSIGNED: 'assigned',
    IN_PROGRESS: 'in_progress',
    TRANSLATED: 'translated',
    IN_REVIEW: 'in_review',
    REVIEWED: 'reviewed',
    REJECTED: 'rejected',
    APPROVED: 'approved',
    DISPUTED: 'disputed'
  },
  
  ticketStatus: {
    OPEN: 'open',
    IN_PROGRESS: 'in_progress',
    RESOLVED: 'resolved',
    CLOSED: 'closed'
  },
  
  projectStatus: {
    DRAFT: 'draft',
    IN_PROGRESS: 'in_progress',
    REVIEWING: 'reviewing',
    COMPLETED: 'completed',
    ARCHIVED: 'archived'
  }
};
