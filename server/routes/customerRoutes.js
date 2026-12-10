import express from 'express';
import { listCustomers, getCustomer } from '../controllers/customerController.js';
import authenticate from '../middleware/authenticate.js';

const router = express.Router();

router.use(authenticate);

// GET /api/customers
router.get('/', listCustomers);

// GET /api/customers/:id
router.get('/:id', getCustomer);

export default router;
