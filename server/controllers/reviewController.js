/**
 * Review controller — handles reviewer decisions on duplicate cases.
 *
 * Assignment rules enforced here:
 *  - A Reviewer only sees and decides cases ASSIGNED TO THEM.
 *  - Opening or deciding someone else's case is refused with 403 "not assigned to you".
 *  - A decision takes an atomic lock, so a double-click or a race can never apply twice.
 *  - Escalation hands the case to ONE senior reviewer / admin, never back to the escalator.
 *  - Admin may act on any open case (override), and that is recorded in the audit log.
 */

import DuplicateCase from '../models/DuplicateCase.js';
import { logAudit } from '../services/auditService.js';
import { linkCustomers, GroupMergeBlockedError } from '../services/resolutionService.js';
import { recordCannotLink } from '../services/cannotLinkService.js';
import { pickEscalationOwner } from '../services/assignmentService.js';

const OPEN = ['pending_review', 'escalated'];
const LOCK_TTL_MS = 5 * 60 * 1000;

/**
 * GET /api/reviews
 *  - Reviewer: only cases assigned to them.
 *  - Admin: all, or ?assignedTo=me | unassigned | <userId>.
 */
export const listReviews = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const skip = (page - 1) * limit;

    const status = req.query.status === 'escalated' ? 'escalated' : 'pending_review';
    const filter = { status };

    if (req.user.role === 'Reviewer') {
      filter.assignedTo = req.user._id; // a reviewer can never widen this
    } else if (req.query.assignedTo === 'me') {
      filter.assignedTo = req.user._id;
    } else if (req.query.assignedTo === 'unassigned') {
      filter.assignedTo = null;
    } else if (req.query.assignedTo) {
      filter.assignedTo = req.query.assignedTo;
    }

    if (req.query.minScore) filter.overallScore = { $gte: parseFloat(req.query.minScore) };
    if (req.query.importBatchId) filter.importBatchId = req.query.importBatchId;

    const [cases, total] = await Promise.all([
      DuplicateCase.find(filter)
        .populate('customerA', 'customerId sourceSystem original normalized ucic ucicVerification kycStatus')
        .populate('customerB', 'customerId sourceSystem original normalized ucic ucicVerification kycStatus')
        .populate('assignedTo', 'name email')
        .sort({ overallScore: -1 })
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
 * POST /api/reviews/:id/decision
 * Body: { decision: 'approved'|'rejected'|'escalated', comment?: string, differentPerson?: boolean }
 *
 * 'approved'  -> centrally validated merge (groupMergeValidator). If validation fails the case
 *                stays open and a 409 with reason codes is returned.
 * 'rejected'  -> by default an explicit reviewer-confirmed DIFFERENT-PERSON decision, which
 *                persists a cannot-link. Send differentPerson:false to reject without creating one.
 */
export const submitDecision = async (req, res, next) => {
  let lockedCaseId = null;
  try {
    const { decision, comment } = req.body;
    const VALID_DECISIONS = ['approved', 'rejected', 'escalated'];

    if (!decision || !VALID_DECISIONS.includes(decision)) {
      return res.status(400).json({
        success: false,
        message: `decision must be one of: ${VALID_DECISIONS.join(', ')}`,
      });
    }

    const dupCase = await DuplicateCase.findById(req.params.id);
    if (!dupCase) {
      return res.status(404).json({ success: false, message: 'Review case not found' });
    }

    if (!OPEN.includes(dupCase.status)) {
      return res.status(409).json({
        success: false,
        message: `Case is already in status '${dupCase.status}' and cannot be re-decided`,
      });
    }

    const isAdmin = req.user.role === 'Admin';
    const ownerId = dupCase.assignedTo ? String(dupCase.assignedTo) : null;
    const isOwner = ownerId === String(req.user._id);

    // Ownership: only the assigned person decides. Admin may override.
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'This case is not assigned to you.' });
    }
    const adminOverride = isAdmin && !isOwner;

    if (decision === 'escalated' && dupCase.status === 'escalated') {
      return res.status(400).json({
        success: false,
        message: 'This case was already escalated. Approve or reject it.',
      });
    }

    const previousStatus = dupCase.status;

    // Atomic lock: only one decision can be in progress for a case.
    const lockExpired = new Date(Date.now() - LOCK_TTL_MS);
    const locked = await DuplicateCase.findOneAndUpdate(
      {
        _id: dupCase._id,
        status: previousStatus,
        assignedTo: dupCase.assignedTo,
        $or: [{ lockedBy: null }, { lockedAt: { $lt: lockExpired } }],
      },
      { $set: { lockedBy: req.user._id, lockedAt: new Date() } },
      { new: true }
    );
    if (!locked) {
      return res.status(409).json({
        success: false,
        message: 'This case was just decided or reassigned, or another decision is in progress. Refresh your queue.',
      });
    }
    lockedCaseId = dupCase._id;

    // Escalation target is chosen up front; refuse cleanly if nobody senior is available.
    let escalateTo = null;
    if (decision === 'escalated') {
      escalateTo = await pickEscalationOwner(req.user._id);
      if (!escalateTo) {
        return res.status(409).json({
          success: false,
          message: 'No senior reviewer or admin is available to receive an escalation. The case was not changed.',
        });
      }
    }

    // 1. Link first (approve only). Nothing is marked approved unless the link really happened.
    let group = null;
    let mergeWarnings = [];
    let differentPersonConfirmed = null;
    if (decision === 'approved') {
      try {
        const linkResult = await linkCustomers(
          dupCase.customerA,
          dupCase.customerB,
          req.user._id,
          req.user.name,
          dupCase._id,
          { mode: 'manual' }
        );
        group = linkResult.group;
        mergeWarnings = linkResult.validation?.warnings || [];
      } catch (linkErr) {
        if (linkErr instanceof GroupMergeBlockedError) {
          // Validation refused the merge: nothing written, case stays open for review.
          return res.status(409).json({
            success: false,
            code: 'GROUP_MERGE_BLOCKED',
            message: linkErr.message,
            reasonCodes: linkErr.reasonCodes,
            blockers: linkErr.blockers,
            contradictions: linkErr.contradictions,
            detail: 'The case is still open. Nothing was changed.',
          });
        }
        console.error('[reviewController] Link failed, case left unchanged:', linkErr.message);
        return res.status(500).json({
          success: false,
          message: 'Could not link the customers. The case is still pending and nothing was changed.',
          detail: linkErr.message,
        });
      }
    }

    // 1b. Reject: an explicit reviewer decision creates the persistent cannot-link FIRST.
    //     If this fails the case is left unchanged and still open.
    let cannotLinkWarning = null;
    if (decision === 'rejected') {
      differentPersonConfirmed = req.body.differentPerson === false ? false : true;
      if (differentPersonConfirmed) {
        try {
          const r = await recordCannotLink({
            customerA: dupCase.customerA,
            customerB: dupCase.customerB,
            actorId: req.user._id,
            actorName: req.user.name,
            caseId: dupCase._id,
            reason: comment || null,
          });
          if (r.groupContainsPair) {
            cannotLinkWarning =
              'These customers are already in the same identity group. Review and unlink that group.';
          }
        } catch (clErr) {
          console.error('[reviewController] Cannot-link failed, case left unchanged:', clErr.message);
          return res.status(500).json({
            success: false,
            message: 'Could not record the different-person decision. The case is still pending and nothing was changed.',
            detail: clErr.message,
          });
        }
      }
    }

    // 2. Record the decision and release the lock in one write.
    const now = new Date();
    const set = {
      status: decision,
      reviewedBy: req.user._id,
      reviewedAt: now,
      reviewerComment: comment || null,
      lockedBy: null,
      lockedAt: null,
    };
    if (group) set.identityGroupId = group._id;
    if (decision === 'rejected') set.differentPersonConfirmed = differentPersonConfirmed;
    if (decision === 'escalated') {
      set.escalatedBy = req.user._id;
      set.escalatedAt = now;
      set.assignedTo = escalateTo;
      set.assignedAt = now;
      set.assignedBy = req.user._id;
    }

    const saved = await DuplicateCase.findOneAndUpdate(
      { _id: dupCase._id, lockedBy: req.user._id },
      { $set: set },
      { new: true }
    );
    lockedCaseId = null; // lock cleared by the write above

    // 3. Audit.
    const auditAction =
      decision === 'approved' ? 'CASE_APPROVED'
      : decision === 'rejected' ? 'CASE_REJECTED'
      : 'CASE_ESCALATED';

    await logAudit({
      actor: req.user._id,
      actorName: req.user.name,
      action: auditAction,
      affectedCustomers: [dupCase.customerA, dupCase.customerB],
      affectedCase: dupCase._id,
      affectedGroup: group?._id || null,
      previousState: { status: previousStatus, assignedTo: ownerId },
      newState: {
        status: decision,
        comment,
        ...(decision === 'escalated' ? { assignedTo: String(escalateTo) } : {}),
      },
      reason: comment,
      metadata: {
        ...(adminOverride ? { adminOverride: true, assignedTo: ownerId } : {}),
        ...(mergeWarnings.length ? { mergeWarnings } : {}),
        ...(decision === 'rejected' ? { differentPersonConfirmed } : {}),
      },
    });

    return res.json({
      success: true,
      message: `Case ${decision} successfully`,
      case: {
        id: saved._id,
        status: saved.status,
        reviewedAt: saved.reviewedAt,
        identityGroupId: group?._id || saved.identityGroupId,
        assignedTo: saved.assignedTo,
      },
      ...(cannotLinkWarning ? { warning: cannotLinkWarning } : {}),
    });
  } catch (error) {
    next(error);
  } finally {
    // Any early exit (link failure, error) must not leave the case locked.
    if (lockedCaseId) {
      await DuplicateCase.updateOne(
        { _id: lockedCaseId, lockedBy: req.user._id },
        { $set: { lockedBy: null, lockedAt: null } }
      ).catch(() => {});
    }
  }
};
