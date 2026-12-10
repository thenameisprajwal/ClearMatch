import express from 'express';
import { getGoldenRecord } from '../controllers/goldenRecordController.js';
import authenticate from '../middleware/authenticate.js';

const router = express.Router();

router.use(authenticate);

// GET /api/golden-records/:id
router.get('/:id', getGoldenRecord);

export default router;
