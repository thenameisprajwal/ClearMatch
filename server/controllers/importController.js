/**
 * Import controller — handles CSV upload and batch status polling.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import multer from 'multer';
import ImportBatch from '../models/ImportBatch.js';
import { logAudit } from '../services/auditService.js';
import { runPipeline } from '../services/pipelineService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Multer configuration ──────────────────────────────────────────────────────
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(__dirname, '..', 'uploads');

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ts = Date.now();
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${ts}_${safe}`);
  },
});

const MAX_MB = parseInt(process.env.MAX_FILE_SIZE_MB || '10', 10);

const fileFilter = (req, file, cb) => {
  if (file.mimetype === 'text/csv' || file.originalname.toLowerCase().endsWith('.csv')) {
    cb(null, true);
  } else {
    cb(new Error('Only CSV files are accepted'), false);
  }
};

export const upload = multer({
  storage,
  limits: { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter,
});

// ── Controllers ───────────────────────────────────────────────────────────────

/**
 * POST /api/import
 * Accepts a CSV upload, creates an ImportBatch, and kicks off pipeline asynchronously.
 */
export const uploadCSV = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No CSV file uploaded' });
    }

    const sourceSystem = req.body.sourceSystem;
    const VALID_SOURCES = ['Branch', 'Website', 'Mobile', 'LoanOrigination', 'Legacy', 'Manual'];
    if (!sourceSystem || !VALID_SOURCES.includes(sourceSystem)) {
      // Delete the uploaded file before rejecting
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({
        success: false,
        message: `sourceSystem is required. Valid values: ${VALID_SOURCES.join(', ')}`,
      });
    }

    // Create ImportBatch immediately
    const batch = await ImportBatch.create({
      filename: req.file.originalname,
      sourceSystem,
      uploadedBy: req.user._id,
      status: 'uploaded',
      processingStage: 'uploaded',
    });

    await logAudit({
      actor: req.user._id,
      actorName: req.user.name,
      action: 'CSV_UPLOADED',
      affectedBatch: batch._id,
      metadata: {
        filename: req.file.originalname,
        sourceSystem,
        fileSize: req.file.size,
      },
    });

    // Start pipeline asynchronously (do not await)
    setImmediate(() => {
      runPipeline(batch._id, req.file.path, sourceSystem, req.user).catch((err) => {
        console.error('[importController] Unhandled pipeline error:', err.message);
      });
    });

    return res.status(202).json({
      success: true,
      message: 'CSV accepted. Processing started asynchronously.',
      batchId: batch._id,
      batch: {
        id: batch._id,
        filename: batch.filename,
        sourceSystem: batch.sourceSystem,
        status: batch.status,
        createdAt: batch.createdAt,
      },
    });
  } catch (error) {
    // Clean up file on unexpected error
    if (req.file?.path) {
      fs.unlink(req.file.path, () => {});
    }
    next(error);
  }
};

/**
 * GET /api/import/:id/status
 * Returns real-time status of an ImportBatch.
 */
export const getBatchStatus = async (req, res, next) => {
  try {
    const batch = await ImportBatch.findById(req.params.id).populate('uploadedBy', 'name email');
    if (!batch) {
      return res.status(404).json({ success: false, message: 'Import batch not found' });
    }
    return res.json({ success: true, batch });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/import
 * Returns paginated list of import batches.
 */
export const listBatches = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '20', 10)));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    // Analysts can only see their own batches
    if (req.user.role === 'Analyst') filter.uploadedBy = req.user._id;

    const [batches, total] = await Promise.all([
      ImportBatch.find(filter)
        .populate('uploadedBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      ImportBatch.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      batches,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/import/sample
 * Serves the sample CSV file for download.
 */
export const downloadSampleCSV = async (req, res, next) => {
  try {
    const samplePath = path.resolve(__dirname, '..', 'sample_data', 'sample_customers.csv');
    if (!fs.existsSync(samplePath)) {
      return res.status(404).json({ success: false, message: 'Sample CSV not found' });
    }
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="sample_customers.csv"');
    fs.createReadStream(samplePath).pipe(res);
  } catch (error) {
    next(error);
  }
};
