/**
 * Scoring service — Stage 5 of the pipeline.
 * Produces explainable similarity scores from field comparison results.
 * Missing fields are unavailable — not counted against the score.
 * Score is similarity, NOT probability.
 *
 * Output also separates:
 *   hardConflicts   – fields that really argue "different person" (ucic, dob, name)
 *   softDifferences – fields people legitimately change over time (phone, email, address)
 */

import { compareCustomers } from './comparison.js';

// A phone/email that differs is weak evidence against (people change numbers over 15 years),
// while a phone/email that matches is real evidence for. So a mismatch only counts at 40%
// of its normal weight in the denominator.
const SOFT_MISMATCH_FIELDS = new Set(['phone', 'email']);
const SOFT_MISMATCH_FACTOR = 0.4;

const DEFAULT_WEIGHTS = {
  ucic: 0.30,
  dob: 0.20,
  name: 0.20,
  phone: 0.15,
  address: 0.10,
  email: 0.05,
};

export function scoreCandidate(customerA, customerB, config = {}) {
  const weights = config.weights || DEFAULT_WEIGHTS;

  const fieldResults = compareCustomers(customerA, customerB);
  const fields = Object.keys(weights);

  let weightedSum = 0;
  let totalAvailableWeight = 0;
  const contributions = {};
  const matchingEvidence = [];
  const conflictingEvidence = [];
  const unavailableEvidence = [];
  const hardConflicts = [];
  const softDifferences = [];
  const reasonCodes = [];

  for (const field of fields) {
    const result = fieldResults[field];
    const w = weights[field] || 0;

    if (!result || result.score === null) {
      contributions[field] = null;
      unavailableEvidence.push(result ? result.explanation : `${field} unavailable`);
      continue;
    }

    const effectiveWeight =
      SOFT_MISMATCH_FIELDS.has(field) && result.score === 0 ? w * SOFT_MISMATCH_FACTOR : w;

    weightedSum += result.score * effectiveWeight;
    totalAvailableWeight += effectiveWeight;
    contributions[field] = result.score * w;

    if (field === 'ucic' && result.contradiction) {
      conflictingEvidence.push(result.explanation);
      hardConflicts.push('ucic');
      reasonCodes.push('UCIC_CONTRADICTION');
      continue;
    }

    if (field === 'name' && (result.givenNameConflict || result.score < 0.6)) {
      conflictingEvidence.push(result.explanation);
      hardConflicts.push('name');
      reasonCodes.push('NAME_DIFFERS');
      continue;
    }

    if (result.score >= 0.8) {
      matchingEvidence.push(result.explanation);
      if (field === 'dob' && result.score === 1) reasonCodes.push('EXACT_DOB_MATCH');
      if (field === 'phone' && result.score === 1) reasonCodes.push('EXACT_PHONE_MATCH');
      if (field === 'email' && result.score === 1) reasonCodes.push('EXACT_EMAIL_MATCH');
      if (field === 'ucic' && result.score >= 0.9) reasonCodes.push('VERIFIED_UCIC_MATCH');
      if (field === 'name' && result.score >= 0.9) reasonCodes.push('HIGH_NAME_SIMILARITY');
      if (field === 'address' && result.score >= 0.85) reasonCodes.push('ADDRESS_MATCH');
    } else if (result.score <= 0.3) {
      conflictingEvidence.push(result.explanation);
      if (field === 'dob') {
        hardConflicts.push('dob');
        reasonCodes.push('DOB_MISMATCH');
      } else {
        softDifferences.push(field);
        if (field === 'phone') reasonCodes.push('PHONE_DIFFERS');
        if (field === 'email') reasonCodes.push('EMAIL_DIFFERS');
        if (field === 'address') reasonCodes.push('ADDRESS_DIFFERS');
      }
    } else {
      // Partial match — neutral, included in score but not highlighted
      matchingEvidence.push(result.explanation);
    }
  }

  const overallScore = totalAvailableWeight > 0 ? weightedSum / totalAvailableWeight : 0;

  if (totalAvailableWeight === 0) {
    reasonCodes.push('NO_COMPARABLE_FIELDS');
  }

  if (fieldResults.ucic?.score === 1 && !fieldResults.ucic?.contradiction) {
    reasonCodes.push('VERIFIED_UCIC_MATCH');
  }

  return {
    overallScore: Math.round(overallScore * 1000) / 1000,
    fieldScores: {
      name: fieldResults.name,
      dob: fieldResults.dob,
      phone: fieldResults.phone,
      email: fieldResults.email,
      address: fieldResults.address,
      ucic: fieldResults.ucic,
    },
    weights,
    contributions,
    matchingEvidence,
    conflictingEvidence,
    unavailableEvidence,
    hardConflicts,
    softDifferences,
    reasonCodes: [...new Set(reasonCodes)],
  };
}
