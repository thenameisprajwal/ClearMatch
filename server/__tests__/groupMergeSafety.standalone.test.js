/**
 * Same safety guarantees on a STANDALONE mongod (no transactions): the merge lock serialises
 * writers and a compensating rollback restores state on failure.
 */
import { jest } from '@jest/globals';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Customer from '../models/Customer.js';
import IdentityGroup from '../models/IdentityGroup.js';
import GoldenRecord from '../models/GoldenRecord.js';
import CannotLink from '../models/CannotLink.js';
import AuditLog from '../models/AuditLog.js';
import DuplicateCase from '../models/DuplicateCase.js';
import MergeLock from '../models/MergeLock.js';
import { linkCustomers, GroupMergeBlockedError } from '../services/resolutionService.js';
import { recordCannotLink } from '../services/cannotLinkService.js';
import { mkCust, snapshotState } from './helpers/mergeTestHelpers.js';

let mongod;
const oid = () => new mongoose.Types.ObjectId();
const snap = (ids) => snapshotState(Customer, IdentityGroup, GoldenRecord, ids);
const link = (a, b, opts = {}) => linkCustomers(a._id, b._id, oid(), 'Tester', null, opts);

beforeAll(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([Customer.init(), IdentityGroup.init(), GoldenRecord.init(), CannotLink.init(), MergeLock.init()]);
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});
beforeEach(async () => {
  await Promise.all([
    Customer.deleteMany({}), IdentityGroup.deleteMany({}), GoldenRecord.deleteMany({}),
    CannotLink.deleteMany({}), AuditLog.deleteMany({}), DuplicateCase.deleteMany({}),
  ]);
});

describe('standalone (no transactions)', () => {
  it('validation still blocks merges', async () => {
    const a = await mkCust({ ucic: 'UC1', verified: true });
    const b = await mkCust({ ucic: 'UC2', verified: true });
    await expect(link(a, b)).rejects.toBeInstanceOf(GroupMergeBlockedError);
    expect(await IdentityGroup.countDocuments()).toBe(0);
  });

  it('failed merge is rolled back: both groups, customers and golden records unchanged', async () => {
    const [a, b, c, d] = await Promise.all([mkCust(), mkCust(), mkCust(), mkCust()]);
    await link(a, b);
    await link(c, d);
    const ids = [a._id, b._id, c._id, d._id];
    const before = await snap(ids);

    jest.spyOn(GoldenRecord, 'findOneAndUpdate').mockRejectedValueOnce(new Error('boom'));
    await expect(link(b, c)).rejects.toThrow('boom');
    jest.restoreAllMocks();

    expect(await snap(ids)).toEqual(before);
  });

  it('a failed brand-new group creation leaves no group behind', async () => {
    const [a, b] = await Promise.all([mkCust(), mkCust()]);
    jest.spyOn(GoldenRecord, 'findOneAndUpdate').mockRejectedValueOnce(new Error('boom'));
    await expect(link(a, b)).rejects.toThrow('boom');
    jest.restoreAllMocks();
    expect(await IdentityGroup.countDocuments()).toBe(0);
    expect((await Customer.findById(a._id).lean()).identityGroupId).toBeNull();
  });

  it('concurrent links violating a cannot-link: exactly one wins', async () => {
    const [a, b, c] = await Promise.all([mkCust(), mkCust(), mkCust()]);
    await recordCannotLink({ customerA: a._id, customerB: c._id, actorId: oid(), actorName: 'Rev' });
    const results = await Promise.allSettled([link(a, b), link(b, c)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const groups = await IdentityGroup.find({}).lean();
    expect(groups).toHaveLength(1);
    expect(groups[0].customerIds).toHaveLength(2);
  });
});
