import express from 'express';
import { body } from 'express-validator';
import { login, getMe, createUser } from '../controllers/authController.js';
import authenticate from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';

const router = express.Router();

router.post(
  '/login',
  [
    body('email').isEmail().withMessage('Valid email required'),
    body('password').notEmpty().withMessage('Password required'),
  ],
  validate,
  login
);

router.get('/me', authenticate, getMe);

router.post(
  '/users',
  authenticate,
  authorize('Admin'),
  [
    body('name').notEmpty().withMessage('Name required'),
    body('email').isEmail().withMessage('Valid email required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('role').isIn(['Admin', 'Reviewer', 'Analyst']).withMessage('Invalid role'),
  ],
  validate,
  createUser
);

export default router;
