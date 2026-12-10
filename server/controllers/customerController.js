/**
 * Customer controller.
 */

import Customer from '../models/Customer.js';

/**
 * GET /api/customers
 * Paginated list of customers with optional filters.
 */
export const listCustomers = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.sourceSystem) filter.sourceSystem = req.query.sourceSystem;
    if (req.query.importBatchId) filter.importBatchId = req.query.importBatchId;
    if (req.query.identityGroupId) filter.identityGroupId = req.query.identityGroupId;
    if (req.query.normalizationStatus) filter.normalizationStatus = req.query.normalizationStatus;
    if (req.query.search) {
      const regex = new RegExp(req.query.search, 'i');
      filter.$or = [
        { 'normalized.fullName': regex },
        { customerId: regex },
        { 'normalized.email': regex },
      ];
    }

    const [customers, total] = await Promise.all([
      Customer.find(filter)
        .select('-blockingKeys') // Don't expose internal blocking keys
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Customer.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      customers,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/customers/:id
 * Returns a single customer by MongoDB _id.
 */
export const getCustomer = async (req, res, next) => {
  try {
    const customer = await Customer.findById(req.params.id)
      .populate('importBatchId', 'filename sourceSystem status createdAt')
      .populate('identityGroupId', 'groupId status customerIds');

    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    return res.json({ success: true, customer });
  } catch (error) {
    next(error);
  }
};
