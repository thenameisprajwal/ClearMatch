import express from 'express';
import { body } from 'express-validator';
import { listIdentities, getIdentity, unlinkCustomerFromGroup } from '../controllers/identityController.js';
import authenticate from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';

const router = express.Router();

router.use(authenticate);

// GET /api/identities
router.get('/', listIdentities);

// GET /api/identities/:id
router.get('/:id', getIdentity);

// POST /api/identities/:groupId/unlink — Reviewer and Admin only
router.post(
  '/:groupId/unlink',
  authorize('Admin', 'Reviewer'),
  [
    body('customerId').notEmpty().withMessage('customerId is required'),
    body('reason').optional().isString().isLength({ max: 500 }),
  ],
  validate,
  unlinkCustomerFromGroup
);

export default router;
