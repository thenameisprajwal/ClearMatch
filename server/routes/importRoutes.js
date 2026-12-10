import express from 'express';
import { upload, uploadCSV, getBatchStatus, listBatches, downloadSampleCSV } from '../controllers/importController.js';
import authenticate from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';

const router = express.Router();

// All import routes require authentication
router.use(authenticate);

// GET /api/import/sample — must come before /:id routes
router.get('/sample', downloadSampleCSV);

// GET /api/import — list all batches
router.get('/', listBatches);

// POST /api/import — upload CSV (Analyst and Admin can upload)
router.post(
  '/',
  authorize('Admin', 'Analyst'),
  upload.single('file'),
  uploadCSV
);

// GET /api/import/:id/status — batch status polling
router.get('/:id/status', getBatchStatus);

export default router;
