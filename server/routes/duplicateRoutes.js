import express from 'express';
import { listDuplicates, getDuplicate } from '../controllers/duplicateController.js';
import authenticate from '../middleware/authenticate.js';

const router = express.Router();

router.use(authenticate);

// GET /api/duplicates
router.get('/', listDuplicates);

// GET /api/duplicates/:id
router.get('/:id', getDuplicate);

export default router;
