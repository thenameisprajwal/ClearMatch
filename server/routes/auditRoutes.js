import express from 'express';
import { listAuditLogs } from '../controllers/auditController.js';
import authenticate from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';

const router = express.Router();

router.use(authenticate);

// GET /api/audit — Admin, Analyst and Reviewer
router.get('/', authorize('Admin', 'Analyst', 'Reviewer'), listAuditLogs);

export default router;
