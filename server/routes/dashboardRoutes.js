import express from 'express';
import { getDashboardStats } from '../controllers/dashboardController.js';
import authenticate from '../middleware/authenticate.js';

const router = express.Router();

router.use(authenticate);

// GET /api/dashboard/stats
router.get('/stats', getDashboardStats);

export default router;
