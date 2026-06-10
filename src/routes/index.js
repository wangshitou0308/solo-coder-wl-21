const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const config = require('../config');

const userController = require('../controllers/userController');
const projectController = require('../controllers/projectController');
const translationUnitController = require('../controllers/translationUnitController');
const termController = require('../controllers/termController');
const translationMemoryController = require('../controllers/translationMemoryController');
const statisticsController = require('../controllers/statisticsController');
const ticketController = require('../controllers/ticketController');

const { authenticate, requireRole, requireAdminOrManager, requireAdmin } = require('../middleware/auth');

const router = express.Router();

const uploadStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = config.upload.dir;
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const crypto = require('crypto');
    const hash = crypto.randomBytes(8).toString('hex');
    const ext = path.extname(file.originalname);
    cb(null, `${timestamp}_${hash}${ext}`);
  }
});

const upload = multer({
  storage: uploadStorage,
  limits: {
    fileSize: config.upload.maxSize,
    files: 20
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (config.upload.allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(null, false);
    }
  }
});

const singleUpload = multer({
  storage: uploadStorage,
  limits: { fileSize: config.upload.maxSize }
});

router.get('/', (req, res) => {
  res.json({
    success: true,
    message: '多语言翻译项目协作与术语管理平台 API',
    version: '1.0.0',
    endpoints: {
      auth: '/api/auth/*',
      users: '/api/users/*',
      projects: '/api/projects/*',
      translationUnits: '/api/units/*',
      terms: '/api/terms/*',
      translationMemory: '/api/tm/*',
      statistics: '/api/statistics/*',
      tickets: '/api/tickets/*'
    }
  });
});

router.post('/auth/register', userController.register);
router.post('/auth/login', userController.login);

router.get('/auth/me', authenticate, userController.getCurrentUser);
router.put('/auth/me', authenticate, userController.updateCurrentUser);
router.put('/auth/password', authenticate, userController.changePassword);

router.get('/users', authenticate, requireAdminOrManager, userController.listUsers);
router.get('/users/:id', authenticate, userController.getUserById);
router.put('/users/:id', authenticate, requireAdminOrManager, userController.updateUser);
router.delete('/users/:id', authenticate, requireAdmin, userController.deleteUser);

router.post('/projects', authenticate, requireAdminOrManager, projectController.createProject);
router.get('/projects', authenticate, projectController.listProjects);
router.get('/projects/:id', authenticate, projectController.getProject);
router.put('/projects/:id', authenticate, requireAdminOrManager, projectController.updateProject);
router.delete('/projects/:id', authenticate, requireAdmin, projectController.deleteProject);

router.post('/projects/:id/files', authenticate, upload.array('files', 10), projectController.uploadFiles);
router.get('/projects/:id/files', authenticate, projectController.listProjectFiles);
router.delete('/projects/:id/files/:fileId', authenticate, requireAdminOrManager, projectController.deleteProjectFile);

router.get('/units', authenticate, translationUnitController.listUnits);
router.get('/units/pool', authenticate, translationUnitController.getTaskPool);
router.get('/units/mine', authenticate, translationUnitController.getMyTasks);
router.get('/units/:id', authenticate, translationUnitController.getUnitById);

router.post('/units/assign', authenticate, requireAdminOrManager, translationUnitController.assignUnits);
router.post('/units/claim', authenticate, translationUnitController.claimUnits);
router.post('/units/:id/unclaim', authenticate, translationUnitController.unclaimUnit);

router.post('/units/:id/edit', authenticate, translationUnitController.startEditing);
router.post('/units/:id/submit', authenticate, translationUnitController.submitTranslation);
router.post('/units/:id/review', authenticate, translationUnitController.reviewUnit);

router.post('/terms', authenticate, requireAdminOrManager, termController.createTerm);
router.get('/terms', authenticate, termController.listTerms);
router.get('/terms/:id', authenticate, termController.getTerm);
router.put('/terms/:id', authenticate, requireAdminOrManager, termController.updateTerm);
router.delete('/terms/:id', authenticate, requireAdminOrManager, termController.deleteTerm);

router.post('/terms/match', authenticate, termController.matchTerms);
router.post('/terms/batch', authenticate, requireAdminOrManager, termController.batchCreateTerms);

router.get('/terms/export/excel', authenticate, termController.exportToExcel);
router.post('/terms/import/excel', authenticate, requireAdminOrManager, singleUpload.single('file'), termController.importFromExcel);
router.get('/terms/export/tbx', authenticate, termController.exportToTBX);
router.post('/terms/import/tbx', authenticate, requireAdminOrManager, singleUpload.single('file'), termController.importFromTBX);

router.post('/tm', authenticate, requireAdminOrManager, translationMemoryController.createEntry);
router.get('/tm', authenticate, translationMemoryController.listEntries);
router.get('/tm/statistics', authenticate, translationMemoryController.getStatistics);
router.get('/tm/:id', authenticate, translationMemoryController.getEntry);
router.put('/tm/:id', authenticate, requireAdminOrManager, translationMemoryController.updateEntry);
router.delete('/tm/:id', authenticate, requireAdminOrManager, translationMemoryController.deleteEntry);

router.post('/tm/match', authenticate, translationMemoryController.match);
router.post('/tm/import', authenticate, requireAdminOrManager, singleUpload.single('file'), translationMemoryController.batchImport);
router.get('/tm/export/excel', authenticate, translationMemoryController.exportToExcel);

router.get('/statistics/dashboard', authenticate, statisticsController.getOverviewDashboard);
router.get('/statistics/translators/monthly', authenticate, statisticsController.getTranslatorMonthlyStats);
router.get('/statistics/translators/ranking', authenticate, statisticsController.getTranslatorRanking);
router.get('/statistics/projects/:projectId/progress', authenticate, statisticsController.getProjectProgress);
router.get('/statistics/projects/:projectId/trend', authenticate, statisticsController.getProjectDailyTrend);
router.post('/statistics/projects/daily-progress', authenticate, requireAdminOrManager, statisticsController.recordDailyProgress);

router.post('/tickets', authenticate, ticketController.createTicket);
router.get('/tickets', authenticate, ticketController.listTickets);
router.get('/tickets/statistics', authenticate, ticketController.getTicketStatistics);
router.get('/tickets/:id', authenticate, ticketController.getTicket);
router.put('/tickets/:id', authenticate, ticketController.updateTicket);
router.delete('/tickets/:id', authenticate, ticketController.deleteTicket);

router.post('/tickets/:id/comments', authenticate, ticketController.addComment);
router.post('/tickets/:id/assign', authenticate, requireAdminOrManager, ticketController.assignTicket);
router.post('/tickets/:id/resolve', authenticate, ticketController.resolveTicket);
router.post('/tickets/:id/close', authenticate, ticketController.closeTicket);

module.exports = router;
