/**
 * Identity controller — manages IdentityGroups and manual unlink operations.
 */

import IdentityGroup from '../models/IdentityGroup.js';
import Customer from '../models/Customer.js';
import GoldenRecord from '../models/GoldenRecord.js';
import { unlinkCustomer } from '../services/resolutionService.js';

/**
 * GET /api/identities
 * Paginated list of identity groups.
 */
export const listIdentities = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '20', 10)));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.status) filter.status = req.query.status;

    const [groups, total] = await Promise.all([
      IdentityGroup.find(filter)
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      IdentityGroup.countDocuments(filter),
    ]);

    // Attach member count (customerIds.length already embedded)
    return res.json({
      success: true,
      groups,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/identities/:id
 * Full detail for an identity group including member customers and golden record.
 */
export const getIdentity = async (req, res, next) => {
  try {
    const group = await IdentityGroup.findById(req.params.id);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Identity group not found' });
    }

    const [members, goldenRecord] = await Promise.all([
      Customer.find({ _id: { $in: group.customerIds } })
        .select('-blockingKeys')
        .lean(),
      GoldenRecord.findOne({ identityGroupId: group._id }).lean(),
    ]);

    return res.json({
      success: true,
      group,
      members,
      goldenRecord,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/identities/:groupId/unlink
 * Remove a customer from an identity group.
 * Body: { customerId: string, reason?: string }
 */
export const unlinkCustomerFromGroup = async (req, res, next) => {
  try {
    const { customerId, reason } = req.body;

    if (!customerId) {
      return res.status(400).json({ success: false, message: 'customerId is required' });
    }

    const group = await IdentityGroup.findById(req.params.groupId);
    if (!group) {
      return res.status(404).json({ success: false, message: 'Identity group not found' });
    }

    const isMember = group.customerIds.some((id) => String(id) === String(customerId));
    if (!isMember) {
      return res.status(400).json({
        success: false,
        message: 'Customer is not a member of this identity group',
      });
    }

    const result = await unlinkCustomer(
      customerId,
      req.user._id,
      req.user.name,
      reason || 'Manual unlink by reviewer'
    );

    return res.json({
      success: true,
      message: 'Customer successfully unlinked',
      result,
    });
  } catch (error) {
    next(error);
  }
};
