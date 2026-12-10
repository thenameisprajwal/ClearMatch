/**
 * Group merge validator — loads the FULL membership of both sides plus every
 * cannot-link constraint among them, then applies the pure rules in groupMergeRules.js.
 * Single entry point used by every code path that can merge identity groups.
 */
import IdentityGroup from '../models/IdentityGroup.js';
import Customer from '../models/Customer.js';
import CannotLink from '../models/CannotLink.js';
import DuplicateCase from '../models/DuplicateCase.js';
import { evaluateGroupMerge } from './groupMergeRules.js';

export class GroupMergeBlockedError extends Error {
  constructor(validation, context = {}) {
    const first = validation.blockers[0] || validation.contradictions[0];
    super(
      validation.decision === 'review_required'
        ? `Merge not performed automatically; human review required: ${first?.message || 'material contradiction'}`
        : `Merge blocked: ${first?.message || 'validation failed'}`
    );
    this.name = 'GroupMergeBlockedError';
    this.code = 'GROUP_MERGE_BLOCKED';
    this.status = 409;
    this.decision = validation.decision;
    this.reasonCodes = validation.reasonCodes;
    this.blockers = validation.blockers;
    this.contradictions = validation.contradictions;
    this.validation = validation;
    this.context = context;
  }
}

/** All active cannot-link constraints whose BOTH endpoints are in ids. */
export async function findCannotLinksAmong(ids, session = null) {
  if (!ids || ids.length < 2) return [];
  const [explicit, legacy] = await Promise.all([
    CannotLink.find({ customerA: { $in: ids }, customerB: { $in: ids }, revokedAt: null })
      .session(session)
      .lean(),
    // Legacy: reviewer rejections made before CannotLink existed (reviewer set, not opted out).
    DuplicateCase.find({
      status: 'rejected',
      reviewedBy: { $ne: null },
      differentPersonConfirmed: { $ne: false },
      customerA: { $in: ids },
      customerB: { $in: ids },
    })
      .select('customerA customerB')
      .session(session)
      .lean(),
  ]);
  return [
    ...explicit.map((c) => ({
      customerA: c.customerA,
      customerB: c.customerB,
      source: 'reviewer_decision',
      caseId: c.caseId,
    })),
    ...legacy.map((c) => ({
      customerA: c.customerA,
      customerB: c.customerB,
      source: 'legacy_reviewer_rejection',
      caseId: c._id,
    })),
  ];
}

async function loadSide(customer, session) {
  const gid = customer.identityGroupId;
  if (!gid) return { group: null, members: [customer], problems: [] };

  const group = await IdentityGroup.findById(gid).session(session).lean();
  if (!group) {
    return {
      group: null,
      members: [customer],
      problems: [`Customer ${customer._id} references missing group ${gid}`],
    };
  }

  const problems = [];
  const listed = new Set(group.customerIds.map(String));
  const [byList, byRef] = await Promise.all([
    Customer.find({ _id: { $in: group.customerIds } }).session(session).lean(),
    Customer.find({ identityGroupId: group._id }).session(session).lean(),
  ]);

  const map = new Map();
  for (const c of [...byList, ...byRef]) map.set(String(c._id), c);

  for (const id of listed) {
    const c = map.get(id);
    if (!c) problems.push(`Group ${group.groupId} lists missing customer ${id}`);
    else if (String(c.identityGroupId) !== String(group._id))
      problems.push(`Customer ${id} is listed in ${group.groupId} but references ${c.identityGroupId || 'no group'}`);
  }
  for (const c of byRef) {
    if (!listed.has(String(c._id)))
      problems.push(`Customer ${c._id} references ${group.groupId} but is not in its member list`);
  }
  if (!listed.has(String(customer._id)))
    problems.push(`Customer ${customer._id} is not in the member list of its group ${group.groupId}`);
  if (listed.size !== group.customerIds.length)
    problems.push(`Group ${group.groupId} has duplicate members`);

  return { group, members: [...map.values()], problems };
}

/**
 * Validate merging the groups (or ungrouped customers) of custA and custB.
 * Call inside the merge lock / transaction so the result matches what gets written.
 */
export async function validateGroupMerge(custA, custB, { session = null, mode = 'automatic' } = {}) {
  const sameGroup =
    custA.identityGroupId && custB.identityGroupId &&
    String(custA.identityGroupId) === String(custB.identityGroupId);

  const A = await loadSide(custA, session);
  const B = sameGroup ? { group: A.group, members: [], problems: [] } : await loadSide(custB, session);

  const ids = [...new Set([...A.members, ...B.members].map((c) => String(c._id)))];
  const cannotLinks = await findCannotLinksAmong(ids, session);

  const validation = evaluateGroupMerge({
    sideA: A.members,
    sideB: B.members,
    cannotLinks,
    initiatingIds: [String(custA._id), String(custB._id)],
    inconsistencies: [...A.problems, ...B.problems],
    mode,
  });

  return { validation, groupA: A.group, groupB: sameGroup ? null : B.group, sideA: A.members, sideB: B.members, sameGroup };
}
