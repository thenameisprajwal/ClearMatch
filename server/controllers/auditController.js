/**
 * Audit log controller — read-only access to audit trail.
 */

import AuditLog from '../models/AuditLog.js';

/**
 * GET /api/audit
 * Returns paginated audit logs. Admins and Reviewers only.
 */
export const listAuditLogs = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.action) filter.action = req.query.action;
    if (req.query.actor) filter.actor = req.query.actor;
    if (req.query.affectedBatch) filter.affectedBatch = req.query.affectedBatch;
    if (req.query.affectedCase) filter.affectedCase = req.query.affectedCase;
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from) filter.createdAt.$gte = new Date(req.query.from);
      if (req.query.to) filter.createdAt.$lte = new Date(req.query.to);
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actor', 'name email role')
        .populate('affectedGroup', 'groupId')
        .populate('affectedCase', 'overallScore status')
        .populate('affectedBatch', 'filename status')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      logs,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};
