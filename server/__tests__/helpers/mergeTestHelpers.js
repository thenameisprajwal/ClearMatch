import mongoose from 'mongoose';
import Customer from '../../models/Customer.js';

let seq = 0;

/** Create a Customer. opts: { ucic, verified, name, dob } */
export async function mkCust(opts = {}) {
  seq += 1;
  const ucic = opts.ucic ?? null;
  return Customer.create({
    customerId: `C${seq}-${new mongoose.Types.ObjectId().toString().slice(-6)}`,
    sourceSystem: 'Branch',
    original: { name: opts.name ?? 'Rahul Sharma', dob: opts.dob ?? '1990-01-01' },
    normalized: { fullName: (opts.name ?? 'Rahul Sharma').toLowerCase(), dob: opts.dob ?? '1990-01-01' },
    ucic,
    ucicVerification: opts.verified
      ? { isVerified: true, verificationSource: 'KYC_Portal', verifiedAt: new Date(), verifiedBy: 'test' }
      : { isVerified: false },
  });
}

export const snapshotState = async (Customer, IdentityGroup, GoldenRecord, ids) => ({
  customers: (await Customer.find({ _id: { $in: ids } }).sort({ _id: 1 }).lean()).map((c) => ({
    id: String(c._id),
    g: c.identityGroupId ? String(c.identityGroupId) : null,
  })),
  groups: (await IdentityGroup.find({}).sort({ _id: 1 }).lean()).map((g) => ({
    id: String(g._id),
    members: g.customerIds.map(String).sort(),
  })),
  golden: (await GoldenRecord.find({}).sort({ identityGroupId: 1 }).lean()).map((r) => ({
    g: String(r.identityGroupId),
    n: r.memberCount,
  })),
});
