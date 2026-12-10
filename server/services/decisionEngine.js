/**
 * Decision engine — Stage 6 of the pipeline.
 *
 * Three outcomes:
 *   auto_linked    – strong proof, nothing contradicts it
 *   pending_review – plausible match, but a human must decide
 *   rejected       – evidence says different people (case + evidence are KEPT, not deleted)
 *
 * Evidence tiers
 *   PROVES   : verified UCIC match (the bank's own customer ID)
 *   SUGGESTS : exact DOB + strong name, but only with a corroborating signal
 *              (phone / email / address) because placeholder DOBs (01/01/1970) are common
 *   WEAK     : phone alone, email alone, address alone, name alone – NEVER auto-link
 *   BLOCKS   : different verified UCICs, different DOB, different given name
 *
 * The score ranks and explains. The evidence rules decide.
 * A wrong merge is costlier than a missed duplicate, so every doubt goes to a human.
 */

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * @param {object} scoringResult - From scoring.scoreCandidate()
 * @param {object} config - { thresholds: { autoLink, reviewRequired, ucicNameFloor? } }
 * @returns {{ status: 'auto_linked'|'pending_review'|'rejected', reasonCodes: string[] }}
 */
export function decide(scoringResult, config = {}) {
  const t = {
    autoLink: 0.9,
    reviewRequired: 0.65,
    ucicNameFloor: 0.75, // verified UCIC + name below this = probably a UCIC data-entry error
    ...(config.thresholds || {}),
  };

  const { overallScore, fieldScores = {}, conflictingEvidence = [] } = scoringResult;
  const reasons = [...(scoringResult.reasonCodes || [])];
  const add = (code) => {
    if (!reasons.includes(code)) reasons.push(code);
  };

  // Hard conflicts = things that really argue "different person" (UCIC, DOB, given name).
  // A changed phone / email / address is NOT a hard conflict: people change those.
  const hard = Array.isArray(scoringResult.hardConflicts)
    ? scoringResult.hardConflicts
    : conflictingEvidence.length > 0
      ? ['legacy']
      : [];

  const ucicContradiction = fieldScores.ucic?.contradiction === true;
  const ucicVerifiedMatch = !ucicContradiction && num(fieldScores.ucic?.score) !== null && fieldScores.ucic.score >= 0.9;
  const nameScore = num(fieldScores.name?.score);
  const dobExact = fieldScores.dob?.score === 1;
  const phoneExact = fieldScores.phone?.score === 1;
  const emailExact = fieldScores.email?.score === 1;
  const addressMatch = num(fieldScores.address?.score) !== null && fieldScores.address.score >= 0.85;

  const corroborated = phoneExact || emailExact || addressMatch;
  const exactIdentifier = ucicVerifiedMatch || dobExact || phoneExact || emailExact;

  if (phoneExact && !ucicVerifiedMatch && !dobExact && (nameScore === null || nameScore < 0.8)) {
    add('PHONE_ONLY_INSUFFICIENT_FOR_AUTOLINK');
  }

  // ── 1. Different verified UCICs: hard block, always a human ──────────────
  if (ucicContradiction) {
    add('UCIC_CONTRADICTION_HARD_BLOCK');
    return { status: 'pending_review', reasonCodes: reasons };
  }

  // ── 2. Verified UCIC match: the strongest proof we have ──────────────────
  if (ucicVerifiedMatch) {
    const nameOk = nameScore === null || nameScore >= t.ucicNameFloor;
    if (hard.length === 0 && nameOk) {
      add('AUTO_LINK_VERIFIED_UCIC');
      add('AUTO_LINK_CONDITIONS_MET');
      return { status: 'auto_linked', reasonCodes: reasons };
    }
    add(nameOk ? 'UCIC_MATCH_BUT_CONFLICT' : 'UCIC_MATCH_BUT_NAME_DIFFERS');
    return { status: 'pending_review', reasonCodes: reasons };
  }

  // ── 3. Exact DOB + strong name (needs a corroborating signal) ────────────
  if (dobExact && nameScore !== null && nameScore >= 0.9 && hard.length === 0) {
    if (corroborated && overallScore >= t.autoLink) {
      add('AUTO_LINK_DOB_NAME_CORROBORATED');
      add('AUTO_LINK_CONDITIONS_MET');
      return { status: 'auto_linked', reasonCodes: reasons };
    }
    if (!corroborated) add('NO_CORROBORATING_EVIDENCE');
    if (overallScore < t.autoLink) add('SCORE_BELOW_AUTOLINK_THRESHOLD');
    return { status: 'pending_review', reasonCodes: reasons };
  }

  // ── 4. Reject: evidence says different people (kept on record) ───────────
  if (hard.includes('dob') && hard.includes('name')) {
    add('REJECTED_DOB_AND_NAME_DIFFER');
    return { status: 'rejected', reasonCodes: reasons };
  }
  if (overallScore < t.reviewRequired && !exactIdentifier) {
    add('REJECTED_LOW_SCORE_NO_IDENTIFIER');
    return { status: 'rejected', reasonCodes: reasons };
  }

  // ── 5. Everything else: a human decides ──────────────────────────────────
  if (hard.length > 0) add('CONFLICTING_EVIDENCE_PRESENT');
  if (overallScore < t.autoLink) add('SCORE_BELOW_AUTOLINK_THRESHOLD');
  add('INSUFFICIENT_VERIFIED_IDENTITY_EVIDENCE');
  return { status: 'pending_review', reasonCodes: reasons };
}
