/**
 * CSV Parser service.
 * Parses a CSV file buffer into validated row objects.
 * Handles header aliases, quoted commas, missing values.
 */

import { parse } from 'csv-parse/sync';

// ── Header alias map ──────────────────────────────────────────────────────────
// Maps all accepted header variants to canonical field names.
const HEADER_ALIASES = {
  // customerId
  customerid: 'customerId',
  customer_id: 'customerId',
  customercode: 'customerId',
  cust_id: 'customerId',

  // sourceSystem (can be provided per-row in multi-source CSVs, or supplied via API param)
  sourcesystem: 'sourceSystem',
  source_system: 'sourceSystem',
  source: 'sourceSystem',

  // name
  name: 'name',
  fullname: 'name',
  customername: 'name',
  full_name: 'name',
  customer_name: 'name',

  // dob
  dob: 'dob',
  dateofbirth: 'dob',
  date_of_birth: 'dob',
  birthdate: 'dob',
  birth_date: 'dob',

  // phone
  phone: 'phone',
  mobile: 'phone',
  mobilenumber: 'phone',
  mobile_number: 'phone',
  phonenumber: 'phone',
  phone_number: 'phone',
  contact: 'phone',

  // email
  email: 'email',
  emailaddress: 'email',
  email_address: 'email',

  // address
  address: 'address',
  residentialaddress: 'address',
  residential_address: 'address',
  fulladdress: 'address',
  full_address: 'address',

  // ucic
  ucic: 'ucic',
  ucic_number: 'ucic',

  // kycStatus
  kycstatus: 'kycStatus',
  kyc_status: 'kycStatus',

  // ucicVerified (if present and truthy, marks UCIC as verified)
  ucicverified: 'ucicVerified',
  ucic_verified: 'ucicVerified',
  ucic_verification: 'ucicVerified',

  // ucicVerificationSource
  ucicverificationsource: 'ucicVerificationSource',
  ucic_verification_source: 'ucicVerificationSource',
  verificationsource: 'ucicVerificationSource',

  // createdYear
  createdyear: 'createdYear',
  created_year: 'createdYear',
  year: 'createdYear',
};

/**
 * Normalize a raw CSV header to a canonical field name.
 * Returns the canonical name or null if not recognized.
 */
function normalizeHeader(raw) {
  const key = raw.trim().toLowerCase().replace(/[\s_-]/g, '');
  // Check alias map (which already strips _ etc but let's also check the stripped version)
  return HEADER_ALIASES[key] || HEADER_ALIASES[raw.trim().toLowerCase()] || null;
}

/**
 * Parse a CSV buffer into an array of validated row objects.
 *
 * @param {Buffer|string} fileContent - CSV file content
 * @param {string} defaultSourceSystem - Used when sourceSystem is not in CSV columns
 * @returns {{ rows: object[], errors: Array<{rowNumber, rawData, error}>, headers: string[] }}
 */
export function parseCSV(fileContent, defaultSourceSystem) {
  let rawRows;
  try {
    rawRows = parse(fileContent, {
      columns: true,           // Use first row as headers
      skip_empty_lines: true,
      trim: true,
      bom: true,               // Strip BOM if present
      relax_quotes: true,
      relax_column_count: true, // Don't crash on mismatched column counts
    });
  } catch (err) {
    throw new Error(`CSV parse error: ${err.message}`);
  }

  if (rawRows.length === 0) {
    throw new Error('CSV file is empty or contains only headers');
  }

  // Build column map from raw headers to canonical names
  const rawHeaders = Object.keys(rawRows[0]);
  const headerMap = {}; // rawHeader → canonicalName
  const unknownHeaders = [];

  for (const h of rawHeaders) {
    const canonical = normalizeHeader(h);
    if (canonical) {
      headerMap[h] = canonical;
    } else {
      unknownHeaders.push(h);
    }
  }

  const detectedCanonicals = new Set(Object.values(headerMap));

  // customerId is mandatory in CSV
  if (!detectedCanonicals.has('customerId')) {
    throw new Error(
      'CSV must contain a customerId column. Accepted names: customerId, customer_id, customerCode'
    );
  }

  // At least one identity field must be present
  const identityFields = ['name', 'dob', 'phone', 'email', 'address', 'ucic'];
  const hasIdentityField = identityFields.some((f) => detectedCanonicals.has(f));
  if (!hasIdentityField) {
    throw new Error(
      'CSV must contain at least one identity field: name, dob, phone, email, address, or ucic'
    );
  }

  const rows = [];
  const errors = [];

  rawRows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // 1-indexed, row 1 = header
    // Map raw headers to canonical names
    const mapped = {};
    for (const [rawH, canonicalH] of Object.entries(headerMap)) {
      const val = rawRow[rawH];
      mapped[canonicalH] = val !== undefined && val !== '' ? val : null;
    }

    // Apply default sourceSystem if not found in row
    if (!mapped.sourceSystem && defaultSourceSystem) {
      mapped.sourceSystem = defaultSourceSystem;
    }

    // ── Row-level validation ──────────────────────────────────────────────
    const rowErrors = [];

    // customerId is required
    if (!mapped.customerId || !mapped.customerId.trim()) {
      rowErrors.push('customerId is required');
    }

    // sourceSystem is required
    if (!mapped.sourceSystem) {
      rowErrors.push('sourceSystem is required (provide via API param or CSV column)');
    } else {
      const VALID = ['Branch', 'Website', 'Mobile', 'LoanOrigination', 'Legacy', 'Manual'];
      if (!VALID.includes(mapped.sourceSystem)) {
        rowErrors.push(
          `Invalid sourceSystem "${mapped.sourceSystem}". Must be one of: ${VALID.join(', ')}`
        );
      }
    }

    // At least one identity field must have a value
    const hasAnyIdentity = identityFields.some((f) => mapped[f] && mapped[f].trim());
    if (!hasAnyIdentity) {
      rowErrors.push('Row must contain at least one identity field (name, dob, phone, email, address, ucic)');
    }

    if (rowErrors.length > 0) {
      errors.push({
        rowNumber,
        rawData: rawRow,
        error: rowErrors.join('; '),
      });
      return; // skip this row
    }

    // ── Build clean row ───────────────────────────────────────────────────
    // Trim all string values
    for (const k of Object.keys(mapped)) {
      if (typeof mapped[k] === 'string') {
        mapped[k] = mapped[k].trim() || null;
      }
    }

    // Parse ucicVerified as boolean
    if (mapped.ucicVerified !== null && mapped.ucicVerified !== undefined) {
      const v = String(mapped.ucicVerified).trim().toLowerCase();
      mapped.ucicVerified = v === 'true' || v === '1' || v === 'yes';
    } else {
      mapped.ucicVerified = false;
    }

    // Parse createdYear as integer
    if (mapped.createdYear) {
      const y = parseInt(mapped.createdYear, 10);
      mapped.createdYear = isNaN(y) ? null : y;
    }

    rows.push(mapped);
  });

  return { rows, errors, headers: rawHeaders };
}
