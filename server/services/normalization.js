/**
 * Normalization service — Stage 2 of the pipeline.
 * All functions preserve original values; they only return normalized results.
 */

const DATE_FORMAT = process.env.PIPELINE_DATE_FORMAT || 'DD/MM/YYYY';

// ── Helpers ──────────────────────────────────────────────────────────────────

function toTitleCase(str) {
  return str
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// ── Name normalization ────────────────────────────────────────────────────────

/**
 * @param {string|null} raw
 * @returns {{ firstName: string|null, lastName: string|null, fullName: string|null }}
 */
export function normalizeName(raw) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) {
    return { firstName: null, lastName: null, fullName: null };
  }
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const parts = cleaned.split(' ');
  const firstName = toTitleCase(parts[0]);
  const lastName = parts.length > 1 ? toTitleCase(parts[parts.length - 1]) : null;
  const fullName = toTitleCase(cleaned);
  return { firstName, lastName, fullName };
}

// ── DOB normalization ─────────────────────────────────────────────────────────

/**
 * Parses DOB strictly based on configured format. Returns ISO 'YYYY-MM-DD' or null.
 * Never guesses ambiguous formats — returns null if input doesn't match the configured format.
 * @param {string|null} raw
 * @param {string} [format] - 'DD/MM/YYYY' | 'MM/DD/YYYY' (defaults to env config)
 * @returns {string|null}
 */
export function normalizeDob(raw, format) {
  if (!raw || typeof raw !== 'string') return null;
  const fmt = format || DATE_FORMAT;

  // Accept separators: / - .
  const cleaned = raw.trim().replace(/[-.\s]/g, '/');
  const parts = cleaned.split('/');
  if (parts.length !== 3) return null;

  let day, month, year;
  if (fmt === 'DD/MM/YYYY') {
    [day, month, year] = parts.map(Number);
  } else if (fmt === 'MM/DD/YYYY') {
    [month, day, year] = parts.map(Number);
  } else {
    return null;
  }

  if (isNaN(day) || isNaN(month) || isNaN(year)) return null;
  if (year < 1900 || year > new Date().getFullYear()) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;

  // Validate date with Date constructor
  const dateObj = new Date(year, month - 1, day);
  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== month - 1 ||
    dateObj.getDate() !== day
  ) {
    return null; // Invalid date (e.g., Feb 30)
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

// ── Phone normalization ───────────────────────────────────────────────────────

/**
 * Normalizes Indian mobile numbers to E.164 format: +91XXXXXXXXXX
 * Accepts: 10-digit, with 0 prefix, with +91 prefix, with spaces/dashes/dots
 * Valid numbers must start with 6, 7, 8, or 9 (Indian mobile ranges)
 * @param {string|null} raw
 * @returns {string|null}
 */
export function normalizePhone(raw) {
  if (!raw || typeof raw !== 'string') return null;

  // Strip all non-digit characters except leading +
  let cleaned = raw.trim().replace(/[\s\-().]/g, '');

  // Remove country code prefix
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith('0')) {
    cleaned = cleaned.slice(1);
  }

  


  // Must be exactly 10 digits and start with 6-9
  if (!/^[6-9]\d{9}$/.test(cleaned)) return null;

  return `+91${cleaned}`;
}

// ── Email normalization ───────────────────────────────────────────────────────

/**
 * Lowercases and trims email. Preserves Gmail + aliases. Does NOT strip them.
 * @param {string|null} raw
 * @returns {string|null}
 */
export function normalizeEmail(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  // Reject multiple @ symbols
  const atCount = (cleaned.match(/@/g) || []).length;
  if (atCount !== 1) return null;
  const atIdx = cleaned.indexOf('@');
  const local = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);
  // Both local and domain must be non-empty
  if (!local || !domain) return null;
  // Domain must contain a dot and have chars before and after the dot
  const domainParts = domain.split('.');
  if (domainParts.length < 2) return null;
  if (domainParts.some((p) => p.length === 0)) return null;
  // Reject consecutive dots or leading/trailing dots
  if (cleaned.includes('..')) return null;
  if (local.startsWith('.') || local.endsWith('.')) return null;
  if (domain.startsWith('.') || domain.endsWith('.')) return null;
  return cleaned;
}

// ── Address normalization ─────────────────────────────────────────────────────

const INDIAN_STATES = new Set([
  'andhra pradesh', 'arunachal pradesh', 'assam', 'bihar', 'chhattisgarh',
  'goa', 'gujarat', 'haryana', 'himachal pradesh', 'jharkhand', 'karnataka',
  'kerala', 'madhya pradesh', 'maharashtra', 'manipur', 'meghalaya', 'mizoram',
  'nagaland', 'odisha', 'punjab', 'rajasthan', 'sikkim', 'tamil nadu', 'telangana',
  'tripura', 'uttar pradesh', 'uttarakhand', 'west bengal', 'delhi',
  'jammu and kashmir', 'ladakh', 'chandigarh', 'puducherry', 'andaman and nicobar',
  'dadra and nagar haveli', 'daman and diu', 'lakshadweep',
]);

/**
 * Best-effort Indian address parsing.
 * @param {string|null} raw
 * @returns {{ addressLine: string|null, city: string|null, state: string|null, pincode: string|null }}
 */
export function normalizeAddress(raw) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) {
    return { addressLine: null, city: null, state: null, pincode: null };
  }

  const trimmed = raw.trim();

  // Extract 6-digit pincode
  const pincodeMatch = trimmed.match(/\b(\d{6})\b/);
  const pincode = pincodeMatch ? pincodeMatch[1] : null;

  // Remove pincode from string for further parsing
  const withoutPin = pincodeMatch ? trimmed.replace(pincodeMatch[0], '').trim() : trimmed;

  // Split on commas or hyphens as address delimiters
  const parts = withoutPin.split(/[,\n]/).map((p) => p.trim()).filter(Boolean);

  if (parts.length === 0) {
    return { addressLine: trimmed, city: null, state: null, pincode };
  }

  // Try to detect state in last parts
  let detectedState = null;
  let stateIndex = -1;
  for (let i = parts.length - 1; i >= 0; i--) {
    if (INDIAN_STATES.has(parts[i].toLowerCase())) {
      detectedState = toTitleCase(parts[i]);
      stateIndex = i;
      break;
    }
  }

  let city = null;
  let addressLineParts = [...parts];

  if (stateIndex >= 0) {
    addressLineParts.splice(stateIndex, 1);
    // City is usually the part just before state
    if (stateIndex > 0 && parts[stateIndex - 1]) {
      city = toTitleCase(parts[stateIndex - 1]);
      // Remove city from address line parts too
      const cityIdx = addressLineParts.indexOf(toTitleCase(parts[stateIndex - 1]));
      if (cityIdx >= 0) addressLineParts.splice(cityIdx, 1);
    }
  } else if (parts.length >= 2) {
    // Last part is likely city if no state found
    city = toTitleCase(parts[parts.length - 1]);
    addressLineParts = parts.slice(0, parts.length - 1);
  }

  const addressLine = addressLineParts.join(', ') || trimmed;

  return {
    addressLine: addressLine || null,
    city,
    state: detectedState,
    pincode,
  };
}

// ── UCIC normalization ────────────────────────────────────────────────────────

/**
 * Trims and uppercases UCIC. Returns null for empty/non-alphanumeric values.
 * @param {string|null} raw
 * @returns {string|null}
 */
export function normalizeUcic(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length > 0 ? cleaned : null;
}

// ── Full customer normalization ───────────────────────────────────────────────

/**
 * Runs all normalizations on a Customer document's original fields.
 * Returns the normalized sub-document object.
 * @param {object} customer - Mongoose Customer document or plain object with .original fields
 * @param {string} [format] - Date format override
 * @returns {object} normalized fields
 */
export function normalizeCustomer(customer, format) {
  const orig = customer.original || {};
  const nameResult = normalizeName(orig.name);
  const dob = normalizeDob(orig.dob, format || DATE_FORMAT);
  const phone = normalizePhone(orig.phone);
  const email = normalizeEmail(orig.email);
  const addressResult = normalizeAddress(orig.address);
  const ucic = normalizeUcic(orig.ucic);
  return {
    firstName: nameResult.firstName,
    lastName: nameResult.lastName,
    fullName: nameResult.fullName,
    dob,
    phone,
    email,
    addressLine: addressResult.addressLine,
    city: addressResult.city,
    state: addressResult.state,
    pincode: addressResult.pincode,
    ucic, // canonical UCIC for use on the Customer.ucic field
  };
}
