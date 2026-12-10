/**
 * Cannot-link service — persists reviewer-confirmed "different person" decisions.
 * Never called for system rejections. Never deleted by unlink/reversal.
 */
import CannotLink from '../models/CannotLink.js';
import Customer from '../models/Customer.js';
import { withMergeLock } from './mergeLockService.js';
import { logAuditCritical } from './auditService.js';

/**
 * Record (idempotently) that customerA and customerB are different people.
 * Serialised with merges via the merge lock, so a concurrent merge either sees this
 * constraint or completes first (in which case `groupContainsPair` is reported).
 */
export async function recordCannotLink({
  customerA,
  customerB,
  actorId = null,
  actorName = 'System',
  caseId = null,
  reason = null,
}) {
  const [lo, hi] = String(customerA) < String(customerB) ? [customerA, customerB] : [customerB, customerA];

  return withMergeLock(`cannot-link:${actorName}`, async () => {
    const [a, b] = await Promise.all([Customer.findById(lo).lean(), Customer.findById(hi).lean()]);
    if (!a || !b) throw new Error('Customer not found for cannot-link');

    const row = await CannotLink.findOneAndUpdate(
      { customerA: lo, customerB: hi },
      {
        $setOnInsert: { source: 'reviewer_decision', caseId, createdBy: actorId, createdByName: actorName, reason },
        $set: { revokedAt: null, revokedBy: null },
      },
      { upsert: true, new: true }
    );

    const groupContainsPair =
      !!a.identityGroupId && !!b.identityGroupId && String(a.identityGroupId) === String(b.identityGroupId);

    await logAuditCritical({
      actor: actorId,
      actorName,
      action: 'CANNOT_LINK_RECORDED',
      affectedCustomers: [lo, hi],
      affectedGroup: groupContainsPair ? a.identityGroupId : null,
      affectedCase: caseId,
      newState: { cannotLinkId: String(row._id), groupContainsPair },
      reason,
      metadata: groupContainsPair
        ? { warning: 'Both customers are already in the same identity group; the group needs manual review/unlink.' }
        : null,
    });

    return { cannotLink: row, groupContainsPair };
  });
}
