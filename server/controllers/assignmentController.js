/**
 * Assignment controller — used by Analyst and Admin to distribute and rebalance review work.
 * Analysts can assign but can NOT approve/reject cases (see reviewRoutes).
 */

import DuplicateCase from '../models/DuplicateCase.js';
import {
  assignPendingCases,
  assignCountToReviewer,
  reassignCases,
  rebalance,
  getWorkload,
} from '../services/assignmentService.js';

export const workload = async (req, res, next) => {
  try {
    res.json({ success: true, ...(await getWorkload()) });
  } catch (e) { next(e); }
};

export const listAssignable = async (req, res, next) => {
  try {
    const filter = { status: { $in: ['pending_review', 'escalated'] } };
    if (req.query.assignedTo === 'unassigned') filter.assignedTo = null;
    else if (req.query.assignedTo) filter.assignedTo = req.query.assignedTo;
    if (req.query.status === 'pending_review' || req.query.status === 'escalated') filter.status = req.query.status;

    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '100', 10)));
    const cases = await DuplicateCase.find(filter)
      .populate('customerA', 'customerId sourceSystem normalized.fullName')
      .populate('customerB', 'customerId sourceSystem normalized.fullName')
      .populate('assignedTo', 'name email')
      .sort({ overallScore: -1 })
      .limit(limit)
      .lean();
    res.json({ success: true, cases });
  } catch (e) { next(e); }
};

export const runAutoAssign = async (req, res, next) => {
  try {
    const out = await assignPendingCases({ actor: req.user._id, actorName: req.user.name });
    res.json({ success: true, ...out });
  } catch (e) { next(e); }
};

export const reassign = async (req, res, next) => {
  try {
    const { caseIds, toUserId } = req.body;
    const out = await reassignCases({ caseIds, toUserId, actor: req.user._id, actorName: req.user.name });
    res.json({ success: true, ...out });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ success: false, message: e.message });
    next(e);
  }
};

export const assignCount = async (req, res, next) => {
  try {
    const out = await assignCountToReviewer({
      toUserId: req.body.toUserId,
      count: req.body.count,
      actor: req.user._id,
      actorName: req.user.name,
    });
    res.json({ success: true, ...out });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ success: false, message: e.message });
    next(e);
  }
};

export const runRebalance = async (req, res, next) => {
  try {
    const out = await rebalance({ actor: req.user._id, actorName: req.user.name });
    res.json({ success: true, ...out });
  } catch (e) { next(e); }
};
