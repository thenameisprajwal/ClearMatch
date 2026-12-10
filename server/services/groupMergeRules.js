/**
 * Group merge rules — PURE functions (no database access).
 *
 * Decides whether two sets of customers may be combined into one identity group.
 * Reuses the existing field comparisons (comparison.js) read-only; it does not
 * change blocking, normalization, scoring, weights or thresholds.
 *
 * HARD BLOCKERS (never merged, automatic or manual):
 *   UCIC_CONFLICT_VERIFIED     two or more DIFFERENT verified UCICs in the combined group
 *   CANNOT_LINK_CONFIRMED      reviewer-confirmed different-person pair inside the combined group
 *   GROUP_INCONSISTENT         group/customer references disagree (merge would spread corruption)
 *
 * MATERIAL CONTRADICTIONS (cross-group pairs only; NOT permanent blockers):
 *   DOB_CONFLICT, GIVEN_NAME_CONFLICT
 *   automatic mode -> merge refused, case stays for human review
 *   manual mode    -> allowed (the reviewer IS the human review) but recorded as warnings
 *
 * NEVER contradictions: changed phone / email / address, missing UCIC, unverified UCIC.
 */

import { compareDob, compareName } from './comparison.js';

export const BLOCK_CODES = Object.freeze({
  UCIC_CONFLICT_VERIFIED: 'UCIC_CONFLICT_VERIFIED',
  CANNOT_LINK_CONFIRMED: 'CANNOT_LINK_CONFIRMED',
  GROUP_INCONSISTENT: 'GROUP_INCONSISTENT'
});

export const CONTRADICTION_CODES = Object.freeze({
  DOB_CONFLICT: 'DOB_CONFLICT',
  GIVEN_NAME_CONFLICT: 'GIVEN_NAME_CONFLICT'
});

const sid = (v) => String(v?._id ?? v);

/** Canonical UCIC string, or null. */
export function canonicalUcic(customer) {
  const raw = customer?.ucic;
  if (raw === null || raw === undefined) return null;
  const v = String(raw).trim().toUpperCase();
  return v === '' ? null : v;
}

/**
 * A UCIC counts as verified ONLY when the flag is true AND a UCIC value exists.
 * An unverified UCIC is never treated as verified.
 */
export function verifiedUcic(customer) {
  if (customer?.ucicVerification?.isVerified !== true) return null;
  return canonicalUcic(customer);
}

const pairKey = (a, b) => {
  const x = sid(a);
  const y = sid(b);
  return x < y ? `${x}|${y}` : `${y}|${x}`;
};

/**
 * @param {object} input
 * @param {object[]} input.sideA   all members of the first group (or [customer] if ungrouped)
 * @param {object[]} input.sideB   all members of the second group (or [customer])
 * @param {object[]} [input.cannotLinks] [{customerA, customerB, source, caseId}]
 * @param {string[]} [input.initiatingIds] the two customers that triggered the operation
 * @param {string[]} [input.inconsistencies] pre-detected group/customer reference problems
 * @param {'automatic'|'manual'} [input.mode='automatic']
 * @returns {{
 *   decision: 'allow'|'block'|'review_required',
 *   allowed: boolean,
 *   blockers: object[],
 *   contradictions: object[],
 *   warnings: object[],
 *   reasonCodes: string[],
 *   summary: object
 * }}
 */
export function evaluateGroupMerge({
  sideA = [],
  sideB = [],
  cannotLinks = [],
  initiatingIds = [],
  inconsistencies = [],
  mode = 'automatic'
}) {
  const blockers = [];
  const contradictions = [];
  const warnings = [];

  const combined = [...sideA, ...sideB];
  const initiating = new Set(initiatingIds.map(String));

  // ── 1. Verified UCIC conflicts across the ENTIRE combined group ───────────
  const byUcic = new Map();
  for (const c of combined) {
    const u = verifiedUcic(c);
    if (!u) continue;
    if (!byUcic.has(u)) byUcic.set(u, new Set());
    byUcic.get(u).add(sid(c));
  }
  if (byUcic.size > 1) {
    blockers.push({
      code: BLOCK_CODES.UCIC_CONFLICT_VERIFIED,
      message: `Combined group would contain different verified UCICs: ${[...byUcic.keys()].join(', ')}.`,
      details: {
        verifiedUcics: [...byUcic.entries()].map(([ucic, ids]) => ({ ucic, customerIds: [...ids] }))
      }
    });
  }

  // ── 2. Reviewer-confirmed cannot-link anywhere in the combined group ──────
  const memberIds = new Set(combined.map(sid));
  const sideAIds = new Set(sideA.map(sid));
  const sideBIds = new Set(sideB.map(sid));
  const seen = new Set();
  const hits = [];
  for (const cl of cannotLinks) {
    const a = sid(cl.customerA);
    const b = sid(cl.customerB);
    if (!memberIds.has(a) || !memberIds.has(b)) continue;
    const key = pairKey(a, b);
    if (seen.has(key)) continue;
    seen.add(key);
    const crossGroup =
      (sideAIds.has(a) && sideBIds.has(b)) || (sideAIds.has(b) && sideBIds.has(a));
    hits.push({
      customerA: a,
      customerB: b,
      source: cl.source || 'reviewer_decision',
      caseId: cl.caseId ? String(cl.caseId) : null,
      crossGroup,
      // true when neither endpoint triggered the operation => purely transitive block
      transitive: !initiating.has(a) && !initiating.has(b)
    });
  }
  if (hits.length > 0) {
    blockers.push({
      code: BLOCK_CODES.CANNOT_LINK_CONFIRMED,
      message: `A reviewer has confirmed ${hits.length} different-person relationship(s) inside the combined group.`,
      details: { pairs: hits }
    });
  }

  // ── 3. Reference consistency ──────────────────────────────────────────────
  if (inconsistencies.length > 0) {
    blockers.push({
      code: BLOCK_CODES.GROUP_INCONSISTENT,
      message: 'Group membership data is inconsistent; refusing to merge until it is repaired.',
      details: { problems: inconsistencies }
    });
  }

  // ── 4. Material contradictions between members of DIFFERENT groups ────────
  for (const a of sideA) {
    for (const b of sideB) {
      if (sid(a) === sid(b)) continue;

      const dob = compareDob(a.normalized, b.normalized);
      if (dob.score === 0) {
        contradictions.push({
          code: CONTRADICTION_CODES.DOB_CONFLICT,
          message: dob.explanation,
          details: { customerA: sid(a), customerB: sid(b) }
        });
      }

      const name = compareName(a.normalized, b.normalized);
      if (name.givenNameConflict) {
        contradictions.push({
          code: CONTRADICTION_CODES.GIVEN_NAME_CONFLICT,
          message: name.explanation,
          details: { customerA: sid(a), customerB: sid(b) }
        });
      }
    }
  }

  // ── Strong UCIC evidence: needs TWO verified members with the SAME UCIC,
  //    one on each side. One verified + one unverified does NOT qualify.
  let strongUcicEvidence = false;
  if (byUcic.size === 1) {
    const [[, ids]] = [...byUcic.entries()];
    strongUcicEvidence =
      [...ids].some((i) => sideAIds.has(i)) && [...ids].some((i) => sideBIds.has(i));
  }

  // ── Decision ──────────────────────────────────────────────────────────────
  let decision = 'allow';
  if (blockers.length > 0) {
    decision = 'block';
  } else if (contradictions.length > 0) {
    if (mode === 'manual') {
      for (const c of contradictions) warnings.push({ ...c, acknowledgedByReviewer: true });
    } else {
      decision = 'review_required';
    }
  }

  const reasonCodes = [
    ...new Set([
      ...blockers.map((b) => b.code),
      ...(decision === 'review_required' ? contradictions.map((c) => c.code) : [])
    ])
  ];

  return {
    decision,
    allowed: decision === 'allow',
    blockers,
    contradictions,
    warnings,
    reasonCodes,
    summary: {
      mode,
      memberCount: combined.length,
      strongUcicEvidence,
      verifiedUcicCount: byUcic.size
    }
  };
}
