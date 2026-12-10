/**
 * Blocking service — Stage 3 of the pipeline.
 * Generates blocking keys and candidate pairs for field comparison.
 */

// ── Soundex (inline, standard algorithm) ─────────────────────────────────────

function soundex(str) {
  if (!str) return '';
  const s = str.toUpperCase().replace(/[^A-Z]/g, '');
  if (!s.length) return '';
  const codes = {
    B: 1, F: 1, P: 1, V: 1,
    C: 2, G: 2, J: 2, K: 2, Q: 2, S: 2, X: 2, Z: 2,
    D: 3, T: 3,
    L: 4,
    M: 5, N: 5,
    R: 6,
  };
  let result = s[0];
  let prev = codes[s[0]] || 0;
  for (let i = 1; i < s.length && result.length < 4; i++) {
    const code = codes[s[i]] || 0;
    if (code && code !== prev) result += code;
    prev = code;
  }
  return result.padEnd(4, '0');
}

// ── Blocking key generation ───────────────────────────────────────────────────

/**
 * Generate blocking keys for a customer.
 * @param {object} customer - Customer document with .normalized and .ucicVerification
 * @returns {string[]}
 */
export function generateBlockingKeys(customer) {
  const keys = [];
  const n = customer.normalized || {};
  const ucicVerified = customer.ucicVerification && customer.ucicVerification.isVerified;

  // Strategy 1: Exact normalized phone
  if (n.phone) {
    keys.push(`PHONE:${n.phone}`);
  }

  // Strategy 2: Exact normalized email
  if (n.email) {
    keys.push(`EMAIL:${n.email}`);
  }

  // Strategy 3: DOB + phonetic surname (Soundex)
  if (n.dob && n.lastName) {
    const sx = soundex(n.lastName);
    keys.push(`DOB_SURNAME:${n.dob}_${sx}`);
  }

  // Strategy 4: Name prefix (first 3 chars of fullName) + DOB
  if (n.fullName && n.dob) {
    const prefix = n.fullName.replace(/\s/g, '').toUpperCase().slice(0, 3);
    if (prefix.length >= 3) {
      keys.push(`NAME_DOB:${prefix}_${n.dob}`);
    }
  }

  // Strategy 6: pincode + surname sound + first initial.
  // Catches duplicates with no DOB and a changed phone number
  // ("Rahul Sharma" vs "Rahul Kumar Sharma", same address, new phone).
  if (n.pincode && n.lastName && n.firstName) {
    keys.push(`ADDR_NAME:${n.pincode}_${soundex(n.lastName)}_${n.firstName.charAt(0).toUpperCase()}`);
  }

  // Strategy 5: Verified UCIC
  if (customer.ucic && ucicVerified) {
    keys.push(`UCIC:${customer.ucic.toUpperCase()}`);
  }

  return keys;
}

// ── Canonical pair key ────────────────────────────────────────────────────────

/**
 * Returns a canonical string key for a pair, ensuring idA < idB lexicographically.
 */
function pairKey(idA, idB) {
  const a = String(idA);
  const b = String(idB);
  return a < b ? `${a}|||${b}` : `${b}|||${a}`;
}

// ── Within-collection candidate pairs ────────────────────────────────────────

/**
 * Find candidate pairs from a single array of customers using blocking.
 * @param {object[]} customers
 * @returns {Array<[string, string]>} Array of [customerAId, customerBId] pairs
 */
export function generateCandidatePairs(customers) {
  const keyMap = new Map(); // blockingKey → Set of customer _id strings

  for (const c of customers) {
    const keys = generateBlockingKeys(c);
    for (const key of keys) {
      if (!keyMap.has(key)) keyMap.set(key, new Set());
      keyMap.get(key).add(String(c._id));
    }
  }

  const seen = new Set();
  const pairs = [];

  for (const [, ids] of keyMap) {
    const idArr = [...ids];
    for (let i = 0; i < idArr.length; i++) {
      for (let j = i + 1; j < idArr.length; j++) {
        const pk = pairKey(idArr[i], idArr[j]);
        if (!seen.has(pk)) {
          seen.add(pk);
          pairs.push([idArr[i], idArr[j]]);
        }
      }
    }
  }

  return pairs;
}

// ── Cross-batch candidate pairs ───────────────────────────────────────────────

/**
 * Find candidate pairs between new customers (from current batch) and existing customers,
 * plus within-batch pairs among the new customers themselves.
 * @param {object[]} newCustomers - customers in the new batch
 * @param {object[]} existingCustomers - customers from prior batches
 * @returns {Array<[string, string]>} Array of [customerAId, customerBId] pairs
 */
export function generateCrossMatchPairs(newCustomers, existingCustomers) {
  // Build key → ids map for existing customers
  const existingKeyMap = new Map();
  for (const c of existingCustomers) {
    const keys = generateBlockingKeys(c);
    for (const key of keys) {
      if (!existingKeyMap.has(key)) existingKeyMap.set(key, new Set());
      existingKeyMap.get(key).add(String(c._id));
    }
  }

  const seen = new Set();
  const pairs = [];

  // Cross-batch pairs: new vs existing
  for (const nc of newCustomers) {
    const ncId = String(nc._id);
    const ncKeys = generateBlockingKeys(nc);
    for (const key of ncKeys) {
      if (existingKeyMap.has(key)) {
        for (const existId of existingKeyMap.get(key)) {
          if (existId === ncId) continue;
          const pk = pairKey(ncId, existId);
          if (!seen.has(pk)) {
            seen.add(pk);
            pairs.push([ncId, existId]);
          }
        }
      }
    }
  }

  // Within-batch pairs
  const withinBatch = generateCandidatePairs(newCustomers);
  for (const [a, b] of withinBatch) {
    const pk = pairKey(a, b);
    if (!seen.has(pk)) {
      seen.add(pk);
      pairs.push([a, b]);
    }
  }

  return pairs;
}
