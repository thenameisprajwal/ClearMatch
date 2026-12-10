/**
 * Assignment service — database side of case assignment.
 *
 * Guarantees
 *  - Every open pending case has at most ONE owner (assignedTo).
 *  - Claims are atomic: an update only applies if the case is still unassigned / still
 *    owned by the expected reviewer, so two runs can never give a case to two people.
 *  - Related cases (sharing a customer) always stay with the same reviewer.
 *  - Escalated cases go to the senior pool (Senior Reviewers + Admins), never back to
 *    the person who escalated them.
 */

import mongoose from 'mongoose';
import DuplicateCase from '../models/DuplicateCase.js';
import User from '../models/User.js';
import { logAudit } from './auditService.js';
import {
  planAssignment,
  planRebalance,
  expandToComponents,
  pickLeastLoaded,
  selectCasesForCount,
} from './assignmentPlanner.js';

const sid = (x) => (x === null || x === undefined ? null : String(x));
const oid = (x) => new mongoose.Types.ObjectId(String(x));

// ── Pools ───────────────────────────────────────────────────────────────────

/** Active, non-senior reviewers: the pool that receives normal pending cases. */
export async function getStandardReviewers(excludeIds = []) {
  return User.find({
    role: 'Reviewer',
    isActive: true,
    isSenior: { $ne: true },
    _id: { $nin: excludeIds.map(oid) },
  })
    .select('_id name email')
    .lean();
}

/** Active Senior Reviewers and Admins: the pool that receives escalated cases. */
export async function getEscalationPool(excludeIds = []) {
  return User.find({
    isActive: true,
    _id: { $nin: excludeIds.map(oid) },
    $or: [{ role: 'Admin' }, { role: 'Reviewer', isSenior: true }],
  })
    .select('_id name email role')
    .lean();
}

const loadOpenPending = async () => {
  const rows = await DuplicateCase.find({ status: 'pending_review' })
    .select('customerA customerB assignedTo')
    .lean();
  return rows.map((r) => ({ id: sid(r._id), a: sid(r.customerA), b: sid(r.customerB), assignedTo: sid(r.assignedTo) }));
};

// ── Auto-assign ─────────────────────────────────────────────────────────────

/**
 * Assign every unassigned pending case. Safe to call repeatedly (idempotent) and
 * concurrently (claims are atomic).
 */
export async function assignPendingCases({ actor = null, actorName = 'System', excludeReviewerIds = [] } = {}) {
  const [open, reviewers] = await Promise.all([loadOpenPending(), getStandardReviewers(excludeReviewerIds)]);
  const unassigned = open.filter((c) => !c.assignedTo).length;

  if (reviewers.length === 0) {
    return { assigned: 0, unassigned, reason: unassigned ? 'NO_ACTIVE_REVIEWERS' : null, perReviewer: {} };
  }

  const { plan } = planAssignment({ cases: open, reviewers: reviewers.map((r) => sid(r._id)) });

  const byReviewer = new Map();
  for (const [caseId, reviewerId] of plan) {
    if (!byReviewer.has(reviewerId)) byReviewer.set(reviewerId, []);
    byReviewer.get(reviewerId).push(caseId);
  }

  const now = new Date();
  let assigned = 0;
  const perReviewer = {};
  for (const [reviewerId, caseIds] of byReviewer) {
    // Atomic claim: only cases that are STILL unassigned and pending are taken.
    const res = await DuplicateCase.updateMany(
      { _id: { $in: caseIds.map(oid) }, status: 'pending_review', assignedTo: null },
      { $set: { assignedTo: oid(reviewerId), assignedAt: now, assignedBy: actor } }
    );
    const n = res.modifiedCount ?? res.nModified ?? 0;
    assigned += n;
    perReviewer[reviewerId] = n;
    if (n > 0) {
      await logAudit({
        actor,
        actorName,
        action: 'CASES_ASSIGNED',
        metadata: { reviewerId, count: n, auto: !actor },
      });
    }
  }

  const stillUnassigned = await DuplicateCase.countDocuments({ status: 'pending_review', assignedTo: null });
  return { assigned, unassigned: stillUnassigned, reason: null, perReviewer };
}

// ── Assign a chosen number of cases to one reviewer ─────────────────────────

/**
 * Give `count` unassigned pending cases to one reviewer (highest similarity first).
 * Related cases (sharing a customer) are never split, so the number given can be a little
 * lower than requested when the next related set would not fit.
 */
export async function assignCountToReviewer({ toUserId, count, actor = null, actorName = 'System' }) {
  const target = await User.findById(toUserId).select('_id role isActive').lean();
  if (!target || !target.isActive || target.role !== 'Reviewer') {
    const e = new Error('Cases can only be assigned to an active Reviewer');
    e.status = 400;
    throw e;
  }

  const rows = await DuplicateCase.find({ status: 'pending_review' })
    .select('customerA customerB assignedTo overallScore')
    .lean();
  const open = rows.map((r) => ({
    id: sid(r._id), a: sid(r.customerA), b: sid(r.customerB), assignedTo: sid(r.assignedTo), score: r.overallScore || 0,
  }));

  const { caseIds } = selectCasesForCount({ cases: open, toUserId: sid(toUserId), count });
  if (caseIds.length === 0) {
    return { assigned: 0, requested: count, unassigned: open.filter((c) => !c.assignedTo).length };
  }

  const now = new Date();
  const res = await DuplicateCase.updateMany(
    { _id: { $in: caseIds.map(oid) }, status: 'pending_review', assignedTo: null },
    { $set: { assignedTo: oid(toUserId), assignedAt: now, assignedBy: actor } }
  );
  const assigned = res.modifiedCount ?? 0;

  if (assigned > 0) {
    await logAudit({
      actor,
      actorName,
      action: 'CASES_ASSIGNED',
      metadata: { reviewerId: sid(toUserId), count: assigned, requested: count, auto: false },
    });
  }
  const left = await DuplicateCase.countDocuments({ status: 'pending_review', assignedTo: null });
  return { assigned, requested: count, unassigned: left };
}

// ── Manual reassignment (Analyst / Admin) ───────────────────────────────────

/**
 * Move cases to one reviewer. Related pending cases move together so a related set is never
 * split between two people.
 */
export async function reassignCases({ caseIds, toUserId, actor, actorName }) {
  const target = await User.findById(toUserId).select('_id name role isActive isSenior').lean();
  if (!target || !target.isActive) {
    const e = new Error('Target user not found or inactive');
    e.status = 400;
    throw e;
  }

  const requested = await DuplicateCase.find({ _id: { $in: caseIds.map(oid) }, status: { $in: ['pending_review', 'escalated'] } })
    .select('status')
    .lean();
  const pendingIds = requested.filter((c) => c.status === 'pending_review').map((c) => sid(c._id));
  const escalatedIds = requested.filter((c) => c.status === 'escalated').map((c) => sid(c._id));

  if (pendingIds.length && (target.role !== 'Reviewer')) {
    const e = new Error('Pending cases can only be assigned to a Reviewer');
    e.status = 400;
    throw e;
  }
  if (escalatedIds.length && !(target.role === 'Admin' || (target.role === 'Reviewer' && target.isSenior))) {
    const e = new Error('Escalated cases can only be assigned to a Senior Reviewer or an Admin');
    e.status = 400;
    throw e;
  }

  let finalPending = [];
  if (pendingIds.length) {
    const open = await loadOpenPending();
    finalPending = expandToComponents(open, pendingIds);
  }

  const now = new Date();
  const notLocked = { $or: [{ lockedBy: null }, { lockedAt: { $lt: new Date(Date.now() - 5 * 60 * 1000) } }] };
  const before = await DuplicateCase.find({ _id: { $in: [...finalPending, ...escalatedIds].map(oid) } })
    .select('assignedTo status')
    .lean();

  const res = await DuplicateCase.updateMany(
    {
      _id: { $in: [...finalPending, ...escalatedIds].map(oid) },
      status: { $in: ['pending_review', 'escalated'] },
      ...notLocked,
    },
    { $set: { assignedTo: oid(toUserId), assignedAt: now, assignedBy: actor } }
  );

  await logAudit({
    actor,
    actorName,
    action: 'CASE_REASSIGNED',
    metadata: {
      toUserId: sid(toUserId),
      requested: caseIds.length,
      moved: res.modifiedCount ?? 0,
      expandedForRelatedCases: finalPending.length - pendingIds.length,
      previousOwners: [...new Set(before.map((b) => sid(b.assignedTo)))],
    },
  });

  return { moved: res.modifiedCount ?? 0, expandedForRelatedCases: finalPending.length - pendingIds.length };
}

// ── Rebalance ───────────────────────────────────────────────────────────────

export async function rebalance({ actor, actorName }) {
  const [open, reviewers] = await Promise.all([loadOpenPending(), getStandardReviewers()]);
  if (reviewers.length < 2) return { moved: 0, reason: 'NEED_AT_LEAST_TWO_REVIEWERS' };

  const { moves } = planRebalance({ cases: open, reviewers: reviewers.map((r) => sid(r._id)) });
  let moved = 0;
  const now = new Date();
  for (const m of moves) {
    const res = await DuplicateCase.updateMany(
      {
        _id: { $in: m.caseIds.map(oid) },
        status: 'pending_review',
        assignedTo: oid(m.from),
        $or: [{ lockedBy: null }, { lockedAt: { $lt: new Date(Date.now() - 5 * 60 * 1000) } }],
      },
      { $set: { assignedTo: oid(m.to), assignedAt: now, assignedBy: actor } }
    );
    moved += res.modifiedCount ?? 0;
  }

  await logAudit({ actor, actorName, action: 'CASES_REBALANCED', metadata: { moves: moves.length, moved } });
  return { moved, moves: moves.length };
}

// ── Escalation ──────────────────────────────────────────────────────────────

/** Choose the senior reviewer / admin with the lightest open escalated queue. Never the escalator. */
export async function pickEscalationOwner(escalatorId) {
  const pool = await getEscalationPool([escalatorId]);
  if (pool.length === 0) return null;
  const counts = await DuplicateCase.aggregate([
    { $match: { status: 'escalated', assignedTo: { $in: pool.map((p) => p._id) } } },
    { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
  ]);
  const loads = Object.fromEntries(counts.map((c) => [sid(c._id), c.n]));
  return pickLeastLoaded(pool.map((p) => sid(p._id)), loads, escalatorId);
}

// ── Workload (analyst / admin screen) ───────────────────────────────────────

export async function getWorkload() {
  const [people, open, decided, unassignedPending, unassignedEscalated] = await Promise.all([
    User.find({ role: { $in: ['Reviewer', 'Admin'] } }).select('name email role isActive isSenior').lean(),
    DuplicateCase.aggregate([
      { $match: { status: { $in: ['pending_review', 'escalated'] }, assignedTo: { $ne: null } } },
      { $group: { _id: { u: '$assignedTo', s: '$status' }, n: { $sum: 1 } } },
    ]),
    DuplicateCase.aggregate([
      { $match: { status: { $in: ['approved', 'rejected'] }, reviewedBy: { $ne: null } } },
      { $group: { _id: '$reviewedBy', n: { $sum: 1 } } },
    ]),
    DuplicateCase.countDocuments({ status: 'pending_review', assignedTo: null }),
    DuplicateCase.countDocuments({ status: 'escalated', assignedTo: null }),
  ]);

  const openMap = {};
  for (const o of open) {
    const k = sid(o._id.u);
    openMap[k] = openMap[k] || { pending: 0, escalated: 0 };
    if (o._id.s === 'pending_review') openMap[k].pending = o.n;
    else openMap[k].escalated = o.n;
  }
  const decidedMap = Object.fromEntries(decided.map((d) => [sid(d._id), d.n]));

  const reviewers = people
    .map((p) => ({
      id: sid(p._id),
      name: p.name,
      email: p.email,
      role: p.role,
      isSenior: !!p.isSenior,
      isActive: p.isActive !== false,
      openPending: openMap[sid(p._id)]?.pending || 0,
      openEscalated: openMap[sid(p._id)]?.escalated || 0,
      decided: decidedMap[sid(p._id)] || 0,
    }))
    // hide idle admins from the table, keep anyone holding cases
    .filter((p) => p.role === 'Reviewer' || p.openPending + p.openEscalated + p.decided > 0);

  return { reviewers, unassignedPending, unassignedEscalated };
}
