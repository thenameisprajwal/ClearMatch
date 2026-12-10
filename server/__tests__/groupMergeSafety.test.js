/**
 * Identity-group merge safety — runs on an in-memory REPLICA SET so the real
 * multi-document transaction path is exercised. Run with:  npm test
 *
 * (The standalone / no-transaction fallback is covered in groupMergeSafety.standalone.test.js.)
 */
import { jest } from '@jest/globals';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import Customer from '../models/Customer.js';
import IdentityGroup from '../models/IdentityGroup.js';
import GoldenRecord from '../models/GoldenRecord.js';
import DuplicateCase from '../models/DuplicateCase.js';
import CannotLink from '../models/CannotLink.js';
import AuditLog from '../models/AuditLog.js';
import { linkCustomers, unlinkCustomer, GroupMergeBlockedError } from '../services/resolutionService.js';
import { recordCannotLink } from '../services/cannotLinkService.js';
import { submitDecision } from '../controllers/reviewController.js';
import { mkCust, snapshotState } from './helpers/mergeTestHelpers.js';

let rs;
const oid = () => new mongoose.Types.ObjectId();
const snap = (ids) => snapshotState(Customer, IdentityGroup, GoldenRecord, ids);

beforeAll(async () => {
  rs = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(rs.getUri());
  await Promise.all([
    Customer.init(), IdentityGroup.init(), GoldenRecord.init(),
    DuplicateCase.init(), CannotLink.init(), AuditLog.init(),
  ]);
  // Pre-create collections: first writes inside a transaction are slower/less reliable otherwise.
  for (const m of [Customer, IdentityGroup, GoldenRecord, DuplicateCase, CannotLink, AuditLog]) {
    await m.createCollection().catch(() => {});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  await rs.stop();
});

beforeEach(async () => {
  await Promise.all([
    Customer.deleteMany({}), IdentityGroup.deleteMany({}), GoldenRecord.deleteMany({}),
    DuplicateCase.deleteMany({}), CannotLink.deleteMany({}), AuditLog.deleteMany({}),
  ]);
  jest.restoreAllMocks();
});

const link = (a, b, opts = {}) =>
  linkCustomers(a._id, b._id, oid(), 'Tester', null, opts);

describe('1. safe group merge', () => {
  it('creates a group, then merges two groups into one with one golden record', async () => {
    const [a, b, c, d] = await Promise.all([mkCust(), mkCust(), mkCust(), mkCust()]);
    await link(a, b);
    await link(c, d);
    expect(await IdentityGroup.countDocuments()).toBe(2);

    const { group } = await link(b, c);
    expect(await IdentityGroup.countDocuments()).toBe(1);
    expect(group.customerIds).toHaveLength(4);
    expect(await GoldenRecord.countDocuments()).toBe(1);
  });
});

describe('2. different verified UCICs block merging', () => {
  it('blocks, writes nothing, audits the blocked attempt', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust({ ucic: 'UC2', verified: true });
    const before = await snap([a._id, b._id]);

    await expect(link(a, b)).rejects.toMatchObject({
      code: 'GROUP_MERGE_BLOCKED',
      reasonCodes: expect.arrayContaining(['UCIC_CONFLICT_VERIFIED']),
    });

    expect(await snap([a._id, b._id])).toEqual(before);
    const log = await AuditLog.findOne({ action: 'GROUP_MERGE_BLOCKED' }).lean();
    expect(log).toBeTruthy();
    expect(log.metadata.reasonCodes).toContain('UCIC_CONFLICT_VERIFIED');
    expect(log.actorName).toBe('Tester');
  });

  it('checks the WHOLE combined group, not just the triggering pair', async () => {
    const a = await mkCust();                                  // no UCIC
    const x = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust();                                  // no UCIC
    const y = await mkCust({ ucic: 'UC2', verified: true });
    await link(a, x);
    await link(b, y);
    await expect(link(a, b)).rejects.toBeInstanceOf(GroupMergeBlockedError);
    expect(await IdentityGroup.countDocuments()).toBe(2);
  });
});

describe('3. missing and unverified UCIC handling', () => {
  it('missing UCIC is not a conflict', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust();
    await expect(link(a, b)).resolves.toBeTruthy();
  });

  it('unverified differing UCICs are not a conflict', async () => {
    const a = await mkCust({ ucic: 'UC1' });
    const b = await mkCust({ ucic: 'UC2' });
    await expect(link(a, b)).resolves.toBeTruthy();
  });

  it('one verified + one unverified is allowed but is NOT strong UCIC evidence', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust({ ucic: 'UC1' });
    const { validation } = await link(a, b);
    expect(validation.summary.strongUcicEvidence).toBe(false);
  });

  it('two matching verified UCICs are strong evidence', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust({ ucic: 'UC1', verified: true });
    const { validation } = await link(a, b);
    expect(validation.summary.strongUcicEvidence).toBe(true);
  });
});

describe('4. matching UCIC with another material contradiction', () => {
  it('automatic linking refuses and leaves it for review; manual proceeds with a recorded warning', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true, dob: '1990-01-01' });
    const b = await mkCust({ ucic: 'UC1', verified: true, dob: '1985-05-05' });

    await expect(link(a, b, { mode: 'automatic' })).rejects.toMatchObject({
      decision: 'review_required',
      reasonCodes: expect.arrayContaining(['DOB_CONFLICT']),
    });
    expect(await IdentityGroup.countDocuments()).toBe(0);

    const res = await link(a, b, { mode: 'manual' });
    expect(res.validation.warnings.map((w) => w.code)).toContain('DOB_CONFLICT');
  });

  it('a changed phone / email / address alone never blocks', async () => {
    const a = await mkCust();
    const b = await mkCust();
    await Customer.updateOne({ _id: a._id }, { $set: { 'normalized.phone': '+911', 'normalized.email': 'a@x.in' } });
    await Customer.updateOne({ _id: b._id }, { $set: { 'normalized.phone': '+922', 'normalized.email': 'b@x.in' } });
    await expect(link(a, b)).resolves.toBeTruthy();
  });
});

describe('5. reviewer-confirmed cannot-link blocks merging', () => {
  it('blocks and survives', async () => {
    const a = await mkCust();
    const b = await mkCust();
    await recordCannotLink({ customerA: a._id, customerB: b._id, actorId: oid(), actorName: 'Rev' });
    await expect(link(a, b, { mode: 'manual' })).rejects.toMatchObject({
      reasonCodes: expect.arrayContaining(['CANNOT_LINK_CONFIRMED']),
    });
    expect(await IdentityGroup.countDocuments()).toBe(0);
  });

  it('legacy reviewer rejections (pre-CannotLink) are honoured too', async () => {
    const a = await mkCust();
    const b = await mkCust();
    await DuplicateCase.create({
      customerA: a._id, customerB: b._id, overallScore: 0.7,
      status: 'rejected', reviewedBy: oid(), reviewedAt: new Date(),
    });
    await expect(link(a, b)).rejects.toBeInstanceOf(GroupMergeBlockedError);
  });
});

describe('6. system rejection does not create cannot-link', () => {
  it('a system-rejected pair can still be merged later', async () => {
    const a = await mkCust();
    const b = await mkCust();
    await DuplicateCase.create({
      customerA: a._id, customerB: b._id, overallScore: 0.2, status: 'rejected', // reviewedBy null = system
    });
    expect(await CannotLink.countDocuments()).toBe(0);
    await expect(link(a, b)).resolves.toBeTruthy();
  });
});

describe('7. cannot-link between non-initiating members blocks a transitive merge', () => {
  it('x (group 1) and y (group 2) are different people -> linking a and b is blocked', async () => {
    const [a, x, b, y] = await Promise.all([mkCust(), mkCust(), mkCust(), mkCust()]);
    await link(a, x);
    await link(b, y);
    await recordCannotLink({ customerA: x._id, customerB: y._id, actorId: oid(), actorName: 'Rev' });
    const before = await snap([a._id, x._id, b._id, y._id]);

    await expect(link(a, b)).rejects.toMatchObject({
      reasonCodes: expect.arrayContaining(['CANNOT_LINK_CONFIRMED']),
    });
    const pair = (await AuditLog.findOne({ action: 'GROUP_MERGE_BLOCKED' }).lean())
      .metadata.blockers[0].details.pairs[0];
    expect(pair.transitive).toBe(true);
    expect(await snap([a._id, x._id, b._id, y._id])).toEqual(before);
  });
});

describe('8. automatic linking cannot bypass validation', () => {
  it('default mode (what the pipeline uses) is strict', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust({ ucic: 'UC2', verified: true });
    await expect(linkCustomers(a._id, b._id, null, 'System', null)).rejects.toBeInstanceOf(GroupMergeBlockedError);
    await expect(linkCustomers(a._id, b._id, null, 'System', null, { mode: 'automatic' })).rejects.toBeInstanceOf(
      GroupMergeBlockedError
    );
    expect(await IdentityGroup.countDocuments()).toBe(0);
  });
});

describe('9. manual approval cannot bypass validation', () => {
  const mkRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    return res;
  };
  const reviewer = { _id: oid(), name: 'Rev', role: 'Admin' };

  it('approving a case with different verified UCICs returns 409, keeps the case open, merges nothing', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust({ ucic: 'UC2', verified: true });
    const c = await DuplicateCase.create({
      customerA: a._id, customerB: b._id, overallScore: 0.8,
      status: 'pending_review', assignedTo: reviewer._id,
    });
    const res = mkRes();
    await submitDecision({ params: { id: String(c._id) }, body: { decision: 'approved' }, user: reviewer }, res, (e) => { throw e; });

    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('GROUP_MERGE_BLOCKED');
    expect(res.body.reasonCodes).toContain('UCIC_CONFLICT_VERIFIED');
    const fresh = await DuplicateCase.findById(c._id).lean();
    expect(fresh.status).toBe('pending_review');
    expect(fresh.lockedBy).toBeNull();
    expect(await IdentityGroup.countDocuments()).toBe(0);
  });

  it('rejecting a case records a cannot-link that later blocks approval of another path', async () => {
    const a = await mkCust();
    const b = await mkCust();
    const c = await DuplicateCase.create({
      customerA: a._id, customerB: b._id, overallScore: 0.8,
      status: 'pending_review', assignedTo: reviewer._id,
    });
    const res = mkRes();
    await submitDecision({ params: { id: String(c._id) }, body: { decision: 'rejected', comment: 'different people' }, user: reviewer }, res, (e) => { throw e; });
    expect(res.statusCode).toBe(200);
    expect(await CannotLink.countDocuments()).toBe(1);
    expect((await DuplicateCase.findById(c._id).lean()).differentPersonConfirmed).toBe(true);
    await expect(link(a, b, { mode: 'manual' })).rejects.toBeInstanceOf(GroupMergeBlockedError);
  });

  it('reject with differentPerson:false creates no cannot-link', async () => {
    const a = await mkCust();
    const b = await mkCust();
    const c = await DuplicateCase.create({
      customerA: a._id, customerB: b._id, overallScore: 0.8,
      status: 'pending_review', assignedTo: reviewer._id,
    });
    const res = mkRes();
    await submitDecision({ params: { id: String(c._id) }, body: { decision: 'rejected', differentPerson: false }, user: reviewer }, res, (e) => { throw e; });
    expect(await CannotLink.countDocuments()).toBe(0);
    await expect(link(a, b)).resolves.toBeTruthy();
  });
});

describe('10. failed merge leaves both groups unchanged', () => {
  it('rolls back when the golden-record step fails mid-merge', async () => {
    const [a, b, c, d] = await Promise.all([mkCust(), mkCust(), mkCust(), mkCust()]);
    await link(a, b);
    await link(c, d);
    const ids = [a._id, b._id, c._id, d._id];
    const before = await snap(ids);
    const auditBefore = await AuditLog.countDocuments({ action: { $in: ['IDENTITY_GROUP_MERGED', 'CUSTOMER_LINKED'] } });

    jest.spyOn(GoldenRecord, 'findOneAndUpdate').mockRejectedValueOnce(new Error('boom'));
    await expect(link(b, c)).rejects.toThrow('boom');

    expect(await snap(ids)).toEqual(before);
    // No success audit rows from the failed attempt; the failure itself IS recorded.
    expect(await AuditLog.countDocuments({ action: { $in: ['IDENTITY_GROUP_MERGED', 'CUSTOMER_LINKED'] } })).toBe(auditBefore);
    expect(await AuditLog.countDocuments({ action: 'GROUP_MERGE_FAILED' })).toBe(1);
  });
});

describe('11. golden record and customer references stay consistent', () => {
  it('after a merge every member points at the kept group; dissolved golden record is gone', async () => {
    const [a, b, c, d, e] = await Promise.all([mkCust(), mkCust(), mkCust(), mkCust(), mkCust()]);
    await link(a, b);
    await link(c, d);
    await link(d, e);
    const { group } = await link(a, c);

    const members = await Customer.find({ identityGroupId: group._id }).lean();
    expect(members.map((m) => String(m._id)).sort()).toEqual(group.customerIds.map(String).sort());
    expect(members).toHaveLength(5);
    expect(await GoldenRecord.countDocuments()).toBe(1);
    expect((await GoldenRecord.findOne({ identityGroupId: group._id }).lean()).memberCount).toBe(5);
    expect(await Customer.countDocuments({ identityGroupId: { $ne: group._id }, _id: { $in: [a._id, b._id, c._id, d._id, e._id] } })).toBe(0);
  });
});

describe('12. concurrency and reversal safety', () => {
  it('two concurrent links that would together violate a cannot-link cannot both succeed', async () => {
    const [a, b, c] = await Promise.all([mkCust(), mkCust(), mkCust()]);
    await recordCannotLink({ customerA: a._id, customerB: c._id, actorId: oid(), actorName: 'Rev' });

    const results = await Promise.allSettled([link(a, b), link(b, c)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const groups = await IdentityGroup.find({}).lean();
    expect(groups).toHaveLength(1);
    expect(groups[0].customerIds).toHaveLength(2);
    // No customer in two groups.
    const withGroup = await Customer.find({ identityGroupId: { $ne: null } }).lean();
    expect(withGroup).toHaveLength(2);
  });

  it('many concurrent links never corrupt membership', async () => {
    const cs = await Promise.all([1, 2, 3, 4, 5, 6].map(() => mkCust()));
    await Promise.allSettled([link(cs[0], cs[1]), link(cs[1], cs[2]), link(cs[3], cs[4]), link(cs[4], cs[5]), link(cs[2], cs[3])]);
    for (const g of await IdentityGroup.find({}).lean()) {
      const owned = await Customer.find({ identityGroupId: g._id }).lean();
      expect(owned.map((c) => String(c._id)).sort()).toEqual(g.customerIds.map(String).sort());
      expect((await GoldenRecord.findOne({ identityGroupId: g._id }).lean()).memberCount).toBe(g.customerIds.length);
    }
  });

  it('unlinking preserves history and cannot-link protection', async () => {
    const [a, b, c] = await Promise.all([mkCust(), mkCust(), mkCust()]);
    await link(a, b);
    await link(b, c);
    await recordCannotLink({ customerA: a._id, customerB: c._id, actorId: oid(), actorName: 'Rev' });
    // (a and c are already together: recording is allowed and flagged, not silently ignored.)

    await unlinkCustomer(c._id, oid(), 'Rev', 'wrong person');
    expect((await Customer.findById(c._id).lean()).identityGroupId).toBeNull();
    expect(await CannotLink.countDocuments()).toBe(1);                       // constraint survived
    expect(await AuditLog.countDocuments({ action: 'CUSTOMER_LINKED' })).toBe(2); // history kept
    expect(await AuditLog.countDocuments({ action: 'CUSTOMER_UNLINKED' })).toBe(1);

    // Re-linking c into a's group is still refused.
    await expect(link(a, c, { mode: 'manual' })).rejects.toBeInstanceOf(GroupMergeBlockedError);
    const g = await IdentityGroup.findOne({}).lean();
    expect(g.customerIds.map(String).sort()).toEqual([String(a._id), String(b._id)].sort());
    expect((await GoldenRecord.findOne({ identityGroupId: g._id }).lean()).memberCount).toBe(2);
  });
});
