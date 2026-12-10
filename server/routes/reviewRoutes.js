import express from 'express';
import { body } from 'express-validator';
import { listReviews, submitDecision } from '../controllers/reviewController.js';
import authenticate from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';

const router = express.Router();

router.use(authenticate);

// GET /api/reviews — Reviewer and Admin
router.get('/', authorize('Admin', 'Reviewer'), listReviews);

// POST /api/reviews/:id/decision — Reviewer and Admin
router.post(
  '/:id/decision',
  authorize('Admin', 'Reviewer'),
  [
    body('decision')
      .isIn(['approved', 'rejected', 'escalated'])
      .withMessage('decision must be approved, rejected, or escalated'),
    body('comment').optional().isString().isLength({ max: 1000 }),
  ],
  validate,
  submitDecision
);

export default router;
