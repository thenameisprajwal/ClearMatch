/**
 * Duplicate case controller.
 */

import DuplicateCase from '../models/DuplicateCase.js';

const OPEN = ['pending_review', 'escalated'];

/**
 * GET /api/duplicates
 * Paginated list of duplicate cases.
 */
export const listDuplicates = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.importBatchId) filter.importBatchId = req.query.importBatchId;
    if (req.query.minScore) filter.overallScore = { $gte: parseFloat(req.query.minScore) };

    // A Reviewer never sees other people's open cases (no wasted time on cases someone else owns).
    if (req.user.role === 'Reviewer') {
      filter.$or = [{ status: { $nin: OPEN } }, { assignedTo: req.user._id }];
    }

    const sortField = req.query.sortBy === 'score' ? { overallScore: -1 } : { createdAt: -1 };

    const [cases, total] = await Promise.all([
      DuplicateCase.find(filter)
        .populate('customerA', 'customerId sourceSystem normalized.fullName normalized.email normalized.phone')
        .populate('customerB', 'customerId sourceSystem normalized.fullName normalized.email normalized.phone')
        .populate('reviewedBy', 'name email')
        .populate('assignedTo', 'name email')
        .sort(sortField)
        .skip(skip)
        .limit(limit)
        .lean(),
      DuplicateCase.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      cases,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/duplicates/:id
 * Full detail for a single duplicate case.
 */
export const getDuplicate = async (req, res, next) => {
  try {
    const dupCase = await DuplicateCase.findById(req.params.id)
      .populate('customerA')
      .populate('customerB')
      .populate('reviewedBy', 'name email role')
      .populate('assignedTo', 'name email role')
      .populate('importBatchId', 'filename sourceSystem status')
      .populate('identityGroupId', 'groupId status');

    if (!dupCase) {
      return res.status(404).json({ success: false, message: 'Duplicate case not found' });
    }

    // Opening another reviewer's open case by URL is refused before any work begins.
    if (
      req.user.role === 'Reviewer' &&
      OPEN.includes(dupCase.status) &&
      String(dupCase.assignedTo?._id || dupCase.assignedTo || '') !== String(req.user._id)
    ) {
      return res.status(403).json({ success: false, message: 'This case is not assigned to you.' });
    }

    return res.json({ success: true, case: dupCase });
  } catch (error) {
    next(error);
  }
};
