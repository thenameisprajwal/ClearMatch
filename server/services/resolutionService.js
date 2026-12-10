/**
 * Resolution service — manages IdentityGroup membership and GoldenRecord lifecycle.
 *
 * SAFETY MODEL (identity-group merge safety)
 *  1. Every link/merge/unlink runs under a MongoDB-backed merge lock (mergeLockService), so
 *     validation and writes always see the same state, even on standalone mongod.
 *  2. Every link goes through validateGroupMerge() (groupMergeValidator) which checks the
 *     ENTIRE combined group: conflicting verified UCICs, reviewer-confirmed cannot-links
 *     between any members, material contradictions, and reference consistency.
 *  3. Writes are atomic:
 *       - replica set / sharded cluster: one multi-document transaction.
 *       - standalone mongod (no transactions): a snapshot is taken before writing and restored
 *         (compensating rollback) if any step fails. This is best-effort — see README note
 *         at the bottom of this comment.
 *  4. Audit entries are written in one batch AFTER the state writes succeed, inside the same
 *     transaction when available. Blocked / failed attempts are audited outside the transaction
 *     so they persist.
 *
 * LIMITATION: without a replica set, the compensating rollback is not crash-safe — if the
 * process dies between the writes and the rollback, state can be left partially updated.
 * Use a replica set in production.
 */

import mongoose from 'mongoose';
import IdentityGroup from '../models/IdentityGroup.js';
import Customer from '../models/Customer.js';
import GoldenRecord from '../models/GoldenRecord.js';
import DuplicateCase from '../models/DuplicateCase.js';
import CannotLink from '../models/CannotLink.js';
import { upsertGoldenRecord } from './goldenRecordService.js';
import { logAudit, logAuditBatch } from './auditService.js';
import { withMergeLock } from './mergeLockService.js';
import { validateGroupMerge, GroupMergeBlockedError } from './groupMergeValidator.js';

export { GroupMergeBlockedError };

async function supportsTransactions() {
  try {
    const info = await mongoose.connection.db.command({ hello: 1 }).catch(() =>
      mongoose.connection.db.command({ isMaster: 1 })
    );
    return !!(info.setName || info.msg === 'isdbgrid');
  } catch {
    return false;
  }
}

// ── Snapshot / compensating rollback (standalone mongod only) ────────────────

async function takeSnapshot({ groupIds = [], customerIds = [] }) {
  const gids = groupIds.filter(Boolean);
  const [groups, customers, goldenRecords, cases] = await Promise.all([
    IdentityGroup.find({ _id: { $in: gids } }).lean(),
    Customer.find({ _id: { $in: customerIds } }).select('identityGroupId').lean(),
    GoldenRecord.find({ identityGroupId: { $in: gids } }).lean(),
    DuplicateCase.find({ identityGroupId: { $in: gids } }).select('identityGroupId').lean(),
  ]);
  return { groupIds: gids, groups, customers, goldenRecords, cases, createdGroupIds: [] };
}

async function restoreSnapshot(snap) {
  const allGroupIds = [...snap.groupIds, ...snap.createdGroupIds];
  for (const g of snap.groups) {
    await IdentityGroup.collection.replaceOne({ _id: g._id }, g, { upsert: true });
  }
  if (snap.createdGroupIds.length) {
    await IdentityGroup.deleteMany({ _id: { $in: snap.createdGroupIds } });
  }
  if (snap.customers.length) {
    await Customer.bulkWrite(
      snap.customers.map((c) => ({
        updateOne: { filter: { _id: c._id }, update: { $set: { identityGroupId: c.identityGroupId ?? null } } },
      }))
    );
  }
  if (snap.cases.length) {
    await DuplicateCase.bulkWrite(
      snap.cases.map((c) => ({
        updateOne: { filter: { _id: c._id }, update: { $set: { identityGroupId: c.identityGroupId ?? null } } },
      }))
    );
  }
  await GoldenRecord.deleteMany({ identityGroupId: { $in: allGroupIds } });
  if (snap.goldenRecords.length) {
    await GoldenRecord.collection.insertMany(snap.goldenRecords);
  }
}

/**
 * Run `work(session, snap)` atomically.
 * @param {(session, snap) => Promise<any>} work
 * @param {() => Promise<object>|null} snapshotFn  builds the snapshot (standalone path only)
 */
async function runAtomically(work, snapshotFn) {
  if (await supportsTransactions()) {
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        result = await work(session, null);
      });
    } finally {
      session.endSession();
    }
    return result;
  }

  // Standalone: validation happens inside work() before any write, and the snapshot is
  // taken by work() through snapFn right before the first write.
  const holder = { snap: null };
  try {
    return await work(null, holder, snapshotFn);
  } catch (err) {
    if (holder.snap) {
      try {
        await restoreSnapshot(holder.snap);
      } catch (rbErr) {
        console.error('[ResolutionService] ROLLBACK FAILED — data may be inconsistent:', rbErr.message);
        err.rollbackFailed = true;
      }
    }
    throw err;
  }
}

async function assertGroupConsistent(groupId, session) {
  const g = await IdentityGroup.findById(groupId).session(session).lean();
  if (!g) throw new Error(`Post-condition failed: group ${groupId} missing`);
  const ids = g.customerIds.map(String);
  if (new Set(ids).size !== ids.length) throw new Error('Post-condition failed: duplicate group members');
  const owned = await Customer.find({ identityGroupId: g._id }).select('_id').session(session).lean();
  const ownedIds = owned.map((c) => String(c._id));
  if (ownedIds.length !== ids.length || !ids.every((i) => ownedIds.includes(i))) {
    throw new Error('Post-condition failed: customer group references do not match group membership');
  }
  const gr = await GoldenRecord.findOne({ identityGroupId: g._id }).session(session).lean();
  if (!gr || gr.memberCount !== ids.length) {
    throw new Error('Post-condition failed: golden record does not match group membership');
  }
}

const sidList = (arr) => arr.map((c) => String(c._id ?? c));

async function auditBlocked(err, { custA, custB, actorId, actorName, affectedCaseId, mode }) {
  await logAudit({
    actor: actorId,
    actorName,
    action: 'GROUP_MERGE_BLOCKED',
    affectedCustomers: [custA._id, custB._id],
    affectedGroup: custA.identityGroupId || custB.identityGroupId || null,
    affectedCase: affectedCaseId,
    previousState: {
      groupA: custA.identityGroupId ? String(custA.identityGroupId) : null,
      groupB: custB.identityGroupId ? String(custB.identityGroupId) : null,
    },
    newState: { outcome: err.decision === 'review_required' ? 'left_for_review' : 'blocked' },
    reason: err.message,
    metadata: {
      mode,
      reasonCodes: err.reasonCodes,
      blockers: err.blockers,
      contradictions: err.contradictions,
    },
  });
}

/**
 * Link two customers into the same IdentityGroup (centrally validated).
 *
 * @param {object} [options]
 * @param {'automatic'|'manual'} [options.mode='automatic'] strictest by default. The import
 *   pipeline passes 'automatic'; reviewer approval passes 'manual'.
 * @throws {GroupMergeBlockedError} when validation fails — nothing is written.
 * @returns {Promise<{group: object, goldenRecord: object, validation: object}>}
 */
export async function linkCustomers(
  customerAId,
  customerBId,
  actorId = null,
  actorName = 'System',
  affectedCaseId = null,
  options = {}
) {
  const mode = options.mode === 'manual' ? 'manual' : 'automatic';

  return withMergeLock(`link:${actorName}`, async () => {
    // Needed for the blocked/failed audit even when work() throws.
    const pre = await Promise.all([Customer.findById(customerAId).lean(), Customer.findById(customerBId).lean()]);
    const [custA, custB] = pre;
    if (!custA) throw new Error(`Customer ${customerAId} not found`);
    if (!custB) throw new Error(`Customer ${customerBId} not found`);

    const work = async (session, holder, snapshotFn) => {
      // Re-read inside the lock/transaction: this is the state we validate and write.
      const a = await Customer.findById(customerAId).session(session).lean();
      const b = await Customer.findById(customerBId).session(session).lean();
      if (!a) throw new Error(`Customer ${customerAId} not found`);
      if (!b) throw new Error(`Customer ${customerBId} not found`);

      // ── Central validation (the ONLY place group merge is allowed or refused) ──
      const { validation, groupA, groupB, sideA, sideB, sameGroup } = await validateGroupMerge(a, b, {
        session,
        mode,
      });
      if (!validation.allowed) throw new GroupMergeBlockedError(validation, { mode });

      const audits = [];
      const base = { actor: actorId, actorName };
      const meta = {
        mode,
        validation: {
          strongUcicEvidence: validation.summary.strongUcicEvidence,
          warnings: validation.warnings,
        },
      };

      if (holder) {
        holder.snap = await snapshotFn({
          groupIds: [groupA?._id, groupB?._id],
          customerIds: [...sidList(sideA), ...sidList(sideB)],
        });
      }

      let targetGroup;
      const gA = a.identityGroupId ? String(a.identityGroupId) : null;
      const gB = b.identityGroupId ? String(b.identityGroupId) : null;

      if (!gA && !gB) {
        const [created] = await IdentityGroup.create(
          [{ customerIds: [a._id, b._id], createdBy: actorId, lastUpdatedBy: actorId }],
          session ? { session } : {}
        );
        targetGroup = created;
        if (holder) holder.snap.createdGroupIds.push(created._id);
        await Customer.updateMany(
          { _id: { $in: [a._id, b._id] } },
          { $set: { identityGroupId: created._id } },
          session ? { session } : {}
        );
        audits.push({
          ...base,
          action: 'IDENTITY_GROUP_CREATED',
          affectedCustomers: [a._id, b._id],
          affectedGroup: created._id,
          affectedCase: affectedCaseId,
          newState: { groupId: created.groupId, memberCount: 2 },
        });
      } else if (gA && !gB) {
        targetGroup = await IdentityGroup.findByIdAndUpdate(
          gA,
          { $addToSet: { customerIds: b._id }, $set: { lastUpdatedBy: actorId } },
          { new: true, ...(session ? { session } : {}) }
        );
        await Customer.updateOne({ _id: b._id }, { $set: { identityGroupId: gA } }, session ? { session } : {});
      } else if (!gA && gB) {
        targetGroup = await IdentityGroup.findByIdAndUpdate(
          gB,
          { $addToSet: { customerIds: a._id }, $set: { lastUpdatedBy: actorId } },
          { new: true, ...(session ? { session } : {}) }
        );
        await Customer.updateOne({ _id: a._id }, { $set: { identityGroupId: gB } }, session ? { session } : {});
      } else if (sameGroup) {
        targetGroup = await IdentityGroup.findById(gA).session(session);
      } else {
        // Both in different groups: merge smaller into larger.
        const [keep, dissolve] =
          groupA.customerIds.length >= groupB.customerIds.length ? [groupA, groupB] : [groupB, groupA];
        const uniqueIds = [...new Set([...keep.customerIds, ...dissolve.customerIds].map(String))];

        const dissolvedGolden = await GoldenRecord.findOne({ identityGroupId: dissolve._id })
          .session(session)
          .lean();

        targetGroup = await IdentityGroup.findByIdAndUpdate(
          keep._id,
          {
            $set: {
              customerIds: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)),
              lastUpdatedBy: actorId,
            },
          },
          { new: true, ...(session ? { session } : {}) }
        );
        await Customer.updateMany(
          { _id: { $in: dissolve.customerIds } },
          { $set: { identityGroupId: keep._id } },
          session ? { session } : {}
        );
        await DuplicateCase.updateMany(
          { identityGroupId: dissolve._id },
          { $set: { identityGroupId: keep._id } },
          session ? { session } : {}
        );
        await IdentityGroup.findByIdAndDelete(dissolve._id, session ? { session } : {});
        // The dissolved group's golden record would otherwise be orphaned.
        await GoldenRecord.deleteOne({ identityGroupId: dissolve._id }, session ? { session } : {});

        audits.push({
          ...base,
          action: 'IDENTITY_GROUP_MERGED',
          affectedCustomers: uniqueIds,
          affectedGroup: keep._id,
          affectedCase: affectedCaseId,
          previousState: {
            mergedGroupId: dissolve.groupId,
            memberCount: dissolve.customerIds.length,
            keptGroupMemberCount: keep.customerIds.length,
            dissolvedGoldenRecord: dissolvedGolden
              ? { memberCount: dissolvedGolden.memberCount, computedAt: dissolvedGolden.computedAt }
              : null,
          },
          newState: { groupId: keep.groupId, memberCount: uniqueIds.length },
          reason: 'Groups merged during link operation',
          metadata: meta,
        });
      }

      audits.push({
        ...base,
        action: 'CUSTOMER_LINKED',
        affectedCustomers: [a._id, b._id],
        affectedGroup: targetGroup._id,
        affectedCase: affectedCaseId,
        metadata: meta,
      });

      const goldenRecord = await upsertGoldenRecord(targetGroup._id, session);
      await assertGroupConsistent(targetGroup._id, session);

      audits.push({
        ...base,
        action: 'GOLDEN_RECORD_UPDATED',
        affectedCustomers: targetGroup.customerIds,
        affectedGroup: targetGroup._id,
        newState: { memberCount: goldenRecord.memberCount, computedAt: goldenRecord.computedAt },
      });

      await logAuditBatch(audits, { session });
      return { group: targetGroup, goldenRecord, validation };
    };

    try {
      return await runAtomically(
        (session, holder, snapshotFn) => work(session, holder, snapshotFn || takeSnapshot),
        takeSnapshot
      );
    } catch (err) {
      if (err instanceof GroupMergeBlockedError) {
        await auditBlocked(err, { custA, custB, actorId, actorName, affectedCaseId, mode });
      } else {
        await logAudit({
          actor: actorId,
          actorName,
          action: 'GROUP_MERGE_FAILED',
          affectedCustomers: [custA._id, custB._id],
          affectedCase: affectedCaseId,
          newState: { outcome: 'failed_no_changes_kept' },
          reason: err.message,
          metadata: { mode, rollbackFailed: !!err.rollbackFailed },
        });
      }
      throw err;
    }
  });
}

/**
 * Unlink (reverse) a customer from its IdentityGroup.
 *  - History is preserved: audit entry with before/after state; closed DuplicateCases keep
 *    their status and old identityGroupId.
 *  - Cannot-link constraints are NEVER touched, so a reversal cannot erase protection.
 *  - Runs under the merge lock and atomically (transaction or compensating rollback).
 */
export async function unlinkCustomer(customerId, actorId = null, actorName = 'System', reason = '') {
  return withMergeLock(`unlink:${actorName}`, async () => {
    const work = async (session, holder, snapshotFn) => {
      const customer = await Customer.findById(customerId).session(session).lean();
      if (!customer) throw new Error(`Customer ${customerId} not found`);
      if (!customer.identityGroupId) throw new Error(`Customer ${customerId} is not in any IdentityGroup`);

      const groupId = customer.identityGroupId;
      const group = await IdentityGroup.findById(groupId).session(session).lean();

      if (holder) {
        holder.snap = await snapshotFn({
          groupIds: [groupId],
          customerIds: [customer._id, ...(group?.customerIds || [])],
        });
      }

      if (!group) {
        await Customer.updateOne({ _id: customerId }, { $set: { identityGroupId: null } }, session ? { session } : {});
        return { status: 'cleaned_inconsistency' };
      }

      const remainingIds = group.customerIds.filter((id) => String(id) !== String(customerId));
      const protectedConstraints = await CannotLink.countDocuments({
        revokedAt: null,
        $or: [{ customerA: customer._id }, { customerB: customer._id }],
      }).session(session);

      const entry = {
        actor: actorId,
        actorName,
        action: 'CUSTOMER_UNLINKED',
        affectedCustomers: [customer._id],
        affectedGroup: groupId,
        previousState: { groupId: group.groupId, memberCount: group.customerIds.length, customerId: String(customer._id) },
        newState: { remainingMembers: remainingIds.length },
        reason,
        metadata: { cannotLinkConstraintsPreserved: protectedConstraints },
      };

      await Customer.updateOne({ _id: customerId }, { $set: { identityGroupId: null } }, session ? { session } : {});

      if (remainingIds.length === 0) {
        await IdentityGroup.findByIdAndDelete(groupId, session ? { session } : {});
        await GoldenRecord.deleteOne({ identityGroupId: groupId }, session ? { session } : {});
        await logAuditBatch([entry], { session });
        return { status: 'group_deleted', groupId };
      }

      await IdentityGroup.findByIdAndUpdate(
        groupId,
        { $set: { customerIds: remainingIds, lastUpdatedBy: actorId } },
        session ? { session } : {}
      );
      const goldenRecord = await upsertGoldenRecord(groupId, session);
      await assertGroupConsistent(groupId, session);

      await logAuditBatch(
        [
          entry,
          {
            actor: actorId,
            actorName,
            action: 'GOLDEN_RECORD_UPDATED',
            affectedCustomers: remainingIds,
            affectedGroup: groupId,
            newState: { memberCount: goldenRecord.memberCount, computedAt: goldenRecord.computedAt },
          },
        ],
        { session }
      );
      return { status: 'unlinked', remainingMembers: remainingIds.length, goldenRecord };
    };

    return runAtomically((session, holder, snapshotFn) => work(session, holder, snapshotFn || takeSnapshot), takeSnapshot);
  });
}
