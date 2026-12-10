import express from 'express';
import { body } from 'express-validator';
import authenticate from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import {
  workload,
  listAssignable,
  runAutoAssign,
  reassign,
  assignCount,
  runRebalance,
} from '../controllers/assignmentController.js';

const router = express.Router();

router.use(authenticate);
// The person who assigns work is Analyst or Admin. Reviewers cannot hand work to each other.
router.use(authorize('Admin', 'Analyst'));

router.get('/workload', workload);
router.get('/cases', listAssignable);
router.post('/run', runAutoAssign);
router.post('/rebalance', runRebalance);
router.post(
  '/reassign',
  [
    body('caseIds').isArray({ min: 1, max: 500 }).withMessage('caseIds must be a non-empty array'),
    body('caseIds.*').isMongoId(),
    body('toUserId').isMongoId().withMessage('toUserId is required'),
  ],
  validate,
  reassign
);
router.post(
  '/assign-count',
  [
    body('toUserId').isMongoId().withMessage('toUserId is required'),
    body('count').isInt({ min: 1, max: 500 }).withMessage('count must be a whole number from 1 to 500').toInt(),
  ],
  validate,
  assignCount
);

export default router;
