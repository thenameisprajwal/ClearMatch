/**
 * Comparison service — Stage 4 of the pipeline.
 * Implements explainable field-level comparison functions.
 * Missing fields return score: null (unavailable, not a mismatch).
 */

// ── Jaro-Winkler (inline implementation) ─────────────────────────────────────

function jaroWinkler(s1, s2) {
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;

  const matchWindow = Math.max(0, Math.floor(Math.max(s1.length, s2.length) / 2) - 1);
  const s1Matches = new Array(s1.length).fill(false);
  const s2Matches = new Array(s2.length).fill(false);
  let matches = 0;

  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(i + matchWindow + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (s2Matches[j] || s1[i] !== s2[j]) continue;
      s1Matches[i] = true;
      s2Matches[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3;

  let prefix = 0;
  for (let i = 0; i < Math.min(4, Math.min(s1.length, s2.length)); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * 0.1 * (1 - jaro);
}

// ── Name comparison ───────────────────────────────────────────────────────────

/**
 * Compare normalized name objects using Jaro-Winkler on fullName.
 * @param {object} normalizedA - { fullName, firstName, lastName }
 * @param {object} normalizedB
 * @returns {{ score: number|null, explanation: string }}
 */
export function compareName(normalizedA, normalizedB) {
  const nameA = normalizedA?.fullName?.toLowerCase();
  const nameB = normalizedB?.fullName?.toLowerCase();

  if (!nameA || !nameB) {
    return { score: null, explanation: 'Name unavailable on one or both records' };
  }

  const tokens = (s) => s.replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const ta = tokens(nameA);
  const tb = tokens(nameB);

  let score = jaroWinkler(nameA, nameB);
  let initialOnly = false;
  let givenNameConflict = false;

  // Token-aware comparison: first name + surname, middle names ignored.
  // Handles "Rahul Sharma" vs "Rahul Kumar Sharma" and "R. Sharma" vs "Rahul Sharma".
  if (ta.length >= 2 && tb.length >= 2) {
    const firstA = ta[0];
    const firstB = tb[0];
    const lastScore = jaroWinkler(ta[ta.length - 1], tb[tb.length - 1]);

    let firstScore;
    if (firstA === firstB) {
      firstScore = 1;
    } else if ((firstA.length === 1 || firstB.length === 1) && firstA[0] === firstB[0]) {
      firstScore = 0.85; // initial only — compatible, but not proof
      initialOnly = true;
    } else {
      firstScore = jaroWinkler(firstA, firstB);
      if (firstScore < 0.75) givenNameConflict = true; // e.g. Rahul vs Sunita
    }

    score = Math.max(score, 0.6 * firstScore + 0.4 * lastScore);
    if (initialOnly) score = Math.min(score, 0.88); // an initial never reaches the auto-link bar
    if (givenNameConflict) score = Math.min(score, 0.7); // same surname is not same person
  }

  const pct = Math.round(score * 100);
  const result = (explanation) => ({ score, explanation, initialOnly, givenNameConflict });
  const pair = `"${normalizedA.fullName}" vs "${normalizedB.fullName}"`;

  if (givenNameConflict) return result(`Given names differ (${pct}%): ${pair}`);
  if (initialOnly) return result(`Name matches only by initial (${pct}%): ${pair}`);
  if (score >= 0.95) return result(`Names match closely (${pct}% similarity): ${pair}`);
  if (score >= 0.8) return result(`Names are similar (${pct}% similarity): ${pair}`);
  if (score >= 0.6) return result(`Names have partial similarity (${pct}%): ${pair}`);
  return result(`Names are dissimilar (${pct}%): ${pair}`);
}

// ── DOB comparison ────────────────────────────────────────────────────────────

/**
 * @param {object} normalizedA - { dob: 'YYYY-MM-DD' | null }
 * @param {object} normalizedB
 * @returns {{ score: 1|0|null, explanation: string }}
 */
export function compareDob(normalizedA, normalizedB) {
  const dobA = normalizedA?.dob;
  const dobB = normalizedB?.dob;

  if (!dobA || !dobB) {
    return { score: null, explanation: 'Date of birth unavailable on one or both records' };
  }

  if (dobA === dobB) {
    return { score: 1, explanation: `Exact DOB match: ${dobA}` };
  }
  return { score: 0, explanation: `DOB mismatch: ${dobA} vs ${dobB}` };
}

// ── Phone comparison ──────────────────────────────────────────────────────────

/**
 * @param {object} normalizedA - { phone: '+91XXXXXXXXXX' | null }
 * @param {object} normalizedB
 * @returns {{ score: 1|0|null, explanation: string }}
 */
export function comparePhone(normalizedA, normalizedB) {
  const phoneA = normalizedA?.phone;
  const phoneB = normalizedB?.phone;

  if (!phoneA || !phoneB) {
    return { score: null, explanation: 'Phone number unavailable on one or both records' };
  }

  if (phoneA === phoneB) {
    return { score: 1, explanation: `Exact phone match: ${phoneA}` };
  }
  return { score: 0, explanation: `Phone mismatch: ${phoneA} vs ${phoneB}` };
}

// ── Email comparison ──────────────────────────────────────────────────────────

/**
 * @param {object} normalizedA - { email: string|null }
 * @param {object} normalizedB
 * @returns {{ score: 1|0|null, explanation: string }}
 */
export function compareEmail(normalizedA, normalizedB) {
  const emailA = normalizedA?.email;
  const emailB = normalizedB?.email;

  if (!emailA || !emailB) {
    return { score: null, explanation: 'Email unavailable on one or both records' };
  }

  if (emailA === emailB) {
    return { score: 1, explanation: `Exact email match: ${emailA}` };
  }
  return { score: 0, explanation: `Email mismatch: ${emailA} vs ${emailB}` };
}

// ── Address comparison ────────────────────────────────────────────────────────

/**
 * @param {object} normalizedA - { addressLine, city, state, pincode }
 * @param {object} normalizedB
 * @returns {{ score: number|null, explanation: string }}
 */
export function compareAddress(normalizedA, normalizedB) {
  const hasDataA = normalizedA && (normalizedA.addressLine || normalizedA.city || normalizedA.pincode);
  const hasDataB = normalizedB && (normalizedB.addressLine || normalizedB.city || normalizedB.pincode);

  if (!hasDataA || !hasDataB) {
    return { score: null, explanation: 'Address unavailable on one or both records' };
  }

  const scores = [];
  const explanations = [];

  // Pincode (exact match, high weight)
  if (normalizedA.pincode && normalizedB.pincode) {
    if (normalizedA.pincode === normalizedB.pincode) {
      scores.push({ s: 1, w: 0.4 });
      explanations.push(`Pincode match: ${normalizedA.pincode}`);
    } else {
      scores.push({ s: 0, w: 0.4 });
      explanations.push(`Pincode mismatch: ${normalizedA.pincode} vs ${normalizedB.pincode}`);
    }
  }

  // City (Jaro-Winkler)
  if (normalizedA.city && normalizedB.city) {
    const cs = jaroWinkler(normalizedA.city.toLowerCase(), normalizedB.city.toLowerCase());
    scores.push({ s: cs, w: 0.3 });
    explanations.push(`City similarity ${Math.round(cs * 100)}%: "${normalizedA.city}" vs "${normalizedB.city}"`);
  }

  // State (exact match)
  if (normalizedA.state && normalizedB.state) {
    const sm = normalizedA.state.toLowerCase() === normalizedB.state.toLowerCase() ? 1 : 0;
    scores.push({ s: sm, w: 0.15 });
    explanations.push(sm ? `State match: ${normalizedA.state}` : `State mismatch: ${normalizedA.state} vs ${normalizedB.state}`);
  }

  // Address line (Jaro-Winkler)
  if (normalizedA.addressLine && normalizedB.addressLine) {
    const as = jaroWinkler(normalizedA.addressLine.toLowerCase(), normalizedB.addressLine.toLowerCase());
    scores.push({ s: as, w: 0.15 });
    explanations.push(`Address line similarity ${Math.round(as * 100)}%`);
  }

  if (scores.length === 0) {
    return { score: null, explanation: 'Insufficient address data to compare' };
  }

  const totalWeight = scores.reduce((sum, x) => sum + x.w, 0);
  const weighted = scores.reduce((sum, x) => sum + x.s * x.w, 0) / totalWeight;

  return {
    score: weighted,
    explanation: explanations.join('; '),
  };
}

// ── UCIC comparison ───────────────────────────────────────────────────────────

/**
 * Compares UCIC values considering verification status.
 * @param {object} customerA - Full Customer document
 * @param {object} customerB - Full Customer document
 * @returns {{ score: number|null, explanation: string, contradiction: boolean }}
 */
export function compareUcic(customerA, customerB) {
  const ucicA = customerA.ucic || null;
  const ucicB = customerB.ucic || null;
  const verifiedA = customerA.ucicVerification?.isVerified || false;
  const verifiedB = customerB.ucicVerification?.isVerified || false;

  if (!ucicA || !ucicB) {
    return {
      score: null,
      explanation: 'UCIC unavailable on one or both records',
      contradiction: false,
    };
  }

  const same = ucicA.toUpperCase() === ucicB.toUpperCase();

  // Both verified
  if (verifiedA && verifiedB) {
    if (same) {
      return {
        score: 1,
        explanation: `Matching verified UCIC: ${ucicA}`,
        contradiction: false,
      };
    } else {
      return {
        score: 0,
        explanation: `Different verified UCICs — strong contradiction: ${ucicA} vs ${ucicB}`,
        contradiction: true,
      };
    }
  }

  // One verified, same value as unverified
  if ((verifiedA || verifiedB) && same) {
    return {
      score: 0.7,
      explanation: `UCIC values match but only one is verified: ${ucicA}`,
      contradiction: false,
    };
  }

  // Both unverified
  if (!verifiedA && !verifiedB) {
    if (same) {
      return {
        score: 0.5,
        explanation: `Unverified UCIC values match: ${ucicA}`,
        contradiction: false,
      };
    } else {
      return {
        score: null,
        explanation: `Unverified UCIC values differ — insufficient evidence for comparison: ${ucicA} vs ${ucicB}`,
        contradiction: false,
      };
    }
  }

  // One verified, different from unverified
  return {
    score: null,
    explanation: 'UCIC comparison inconclusive — values differ with partial verification',
    contradiction: false,
  };
}

// ── Full customer comparison ──────────────────────────────────────────────────

/**
 * Run all field comparisons for a pair of customers.
 * @param {object} customerA - Full Customer document
 * @param {object} customerB - Full Customer document
 * @returns {object} All field comparison results
 */
export function compareCustomers(customerA, customerB) {
  return {
    name: compareName(customerA.normalized, customerB.normalized),
    dob: compareDob(customerA.normalized, customerB.normalized),
    phone: comparePhone(customerA.normalized, customerB.normalized),
    email: compareEmail(customerA.normalized, customerB.normalized),
    address: compareAddress(customerA.normalized, customerB.normalized),
    ucic: compareUcic(customerA, customerB),
  };
}
