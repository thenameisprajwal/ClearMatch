/**
 * Golden Record service — derives consolidated profile from IdentityGroup members.
 * Never modifies Customer records. Field-level source attribution on every field.
 */

import IdentityGroup from '../models/IdentityGroup.js';
import Customer from '../models/Customer.js';
import GoldenRecord from '../models/GoldenRecord.js';

/**
 * Pick the best value for a field from a list of customers.
 * Preference order:
 * 1. Customer with KYC status 'Completed' (for name/ucic fields)
 * 2. Customer where the field is verified (for UCIC)
 * 3. Most recent customer (by createdAt)
 * Returns { value, sourceCustomerId, sourceCustomerExternalId } or empty if no value found.
 */
function pickBest(customers, getValueFn, preferKyc = false, preferVerifiedUcic = false) {
  const withValues = customers
    .map((c) => ({ customer: c, value: getValueFn(c) }))
    .filter((x) => x.value !== null && x.value !== undefined && x.value !== '');

  if (withValues.length === 0) return { value: null, sourceCustomerId: null, sourceCustomerExternalId: null };

  let best = withValues[0];

  if (preferVerifiedUcic) {
    const verified = withValues.find((x) => x.customer.ucicVerification?.isVerified);
    if (verified) best = verified;
  } else if (preferKyc) {
    const kycComplete = withValues.find((x) => x.customer.kycStatus === 'Completed');
    if (kycComplete) best = kycComplete;
  }

  // Fallback: most recent by createdAt
  if (!preferKyc && !preferVerifiedUcic) {
    best = withValues.reduce((a, b) =>
      new Date(a.customer.createdAt) >= new Date(b.customer.createdAt) ? a : b
    );
  }

  return {
    value: best.value,
    sourceCustomerId: best.customer._id,
    sourceCustomerExternalId: best.customer.customerId,
  };
}

/**
 * Compute and upsert the GoldenRecord for an IdentityGroup.
 * @param {string|ObjectId} identityGroupId
 * @param {object} [session] - Optional MongoDB session for transactional writes
 * @returns {Promise<object>} The upserted GoldenRecord
 */
export async function upsertGoldenRecord(identityGroupId, session = null) {
  const sessionOpts = session ? { session } : {};

  const group = await IdentityGroup.findById(identityGroupId).session(session);
  if (!group) throw new Error(`IdentityGroup ${identityGroupId} not found`);

  const customers = await Customer.find({ _id: { $in: group.customerIds } }).session(session);
  if (customers.length === 0) {
    throw new Error(`IdentityGroup ${identityGroupId} has no member customers`);
  }

  // Pick best value for each field
  const name = pickBest(customers, (c) => c.normalized?.fullName || c.original?.name, true, false);
  const dob = pickBest(customers, (c) => c.normalized?.dob || c.original?.dob, false, false);
  const phone = pickBest(customers, (c) => c.normalized?.phone || c.original?.phone, false, false);
  const email = pickBest(customers, (c) => c.normalized?.email || c.original?.email, false, false);
  const address = pickBest(
    customers,
    (c) => {
      const n = c.normalized;
      if (n?.addressLine) return n.addressLine + (n.city ? `, ${n.city}` : '') + (n.state ? `, ${n.state}` : '') + (n.pincode ? ` - ${n.pincode}` : '');
      return c.original?.address || null;
    },
    false,
    false
  );
  const ucic = pickBest(customers, (c) => c.ucic || c.normalized?.ucic || c.original?.ucic, false, true);

  const goldenRecord = await GoldenRecord.findOneAndUpdate(
    { identityGroupId },
    {
      identityGroupId,
      name,
      dob,
      phone,
      email,
      address,
      ucic,
      memberCount: customers.length,
      computedAt: new Date(),
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, ...sessionOpts }
  );

  return goldenRecord;
}

