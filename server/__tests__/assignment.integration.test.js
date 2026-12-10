/**
 * Integration tests for case assignment, ownership enforcement and escalation.
 * Uses an in-memory MongoDB (mongodb-memory-server) — run with:  npm test
 *
 * NOTE: written without being executed against a database. If one fails, the failure
 * message shows exactly which rule is not holding.
 */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import jwt from 'jsonwebtoken';

let mongod, app, User, DuplicateCase, svc;
const SECRET = 'test-secret';
const oid = () => new mongoose.Types.ObjectId();
const tokenFor = (u) => `Bearer ${jwt.sign({ id: String(u._id) }, SECRET)}`;

let admin, analyst, r1, r2, senior;

const mkCase = (a = oid(), b = oid(), extra = {}) =>
  DuplicateCase.create({ customerA: a, customerB: b, overallScore: 0.8, status: 'pending_review', ...extra });

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  ({ default: app } = await import('../app.js'));
  ({ default: User } = await import('../models/User.js'));
  ({ default: DuplicateCase } = await import('../models/DuplicateCase.js'));
  svc = await import('../services/assignmentService.js');
  await DuplicateCase.init();

  const pw = 'Password@123';
  admin = await User.create({ name: 'Admin', email: 'a@t.in', password: pw, role: 'Admin' });
  analyst = await User.create({ name: 'Analyst', email: 'an@t.in', password: pw, role: 'Analyst' });
  r1 = await User.create({ name: 'R1', email: 'r1@t.in', password: pw, role: 'Reviewer' });
  r2 = await User.create({ name: 'R2', email: 'r2@t.in', password: pw, role: 'Reviewer' });
  senior = await User.create({ name: 'Senior', email: 's@t.in', password: pw, role: 'Reviewer', isSenior: true });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await DuplicateCase.deleteMany({});
});

describe('auto-assign', () => {
  it('gives every pending case exactly one owner, split between reviewers', async () => {
    await Promise.all([1, 2, 3, 4].map(() => mkCase()));
    const out = await svc.assignPendingCases({});
    expect(out.assigned).toBe(4);
    const cases = await DuplicateCase.find({});
    expect(cases.every((c) => c.assignedTo)).toBe(true);
    const n1 = cases.filter((c) => String(c.assignedTo) === String(r1._id)).length;
    const n2 = cases.filter((c) => String(c.assignedTo) === String(r2._id)).length;
    expect(n1).toBe(2);
    expect(n2).toBe(2);
    // senior reviewers do not receive normal pending cases
    expect(cases.some((c) => String(c.assignedTo) === String(senior._id))).toBe(false);
  });

  it('is idempotent and safe to run twice', async () => {
    await Promise.all([1, 2, 3].map(() => mkCase()));
    await svc.assignPendingCases({});
    const again = await svc.assignPendingCases({});
    expect(again.assigned).toBe(0);
  });

  it('keeps cases that share a customer with the same reviewer', async () => {
    const A = oid(), B = oid(), C = oid();
    await mkCase(A, B);
    await mkCase(B, C);
    await mkCase();
    await svc.assignPendingCases({});
    const [c1, c2] = await Promise.all([
      DuplicateCase.findOne({ customerA: A }),
      DuplicateCase.findOne({ customerB: C }),
    ]);
    expect(String(c1.assignedTo)).toBe(String(c2.assignedTo));
  });

  it('sends a later case about an already-owned customer to the same reviewer', async () => {
    const A = oid(), B = oid();
    await mkCase(A, B);
    await svc.assignPendingCases({});
    const owner = (await DuplicateCase.findOne({ customerA: A })).assignedTo;
    const later = await mkCase(B, oid());
    await svc.assignPendingCases({});
    expect(String((await DuplicateCase.findById(later._id)).assignedTo)).toBe(String(owner));
  });
});

describe('ownership enforcement', () => {
  it('a reviewer only lists their own cases', async () => {
    const mine = await mkCase(oid(), oid(), { assignedTo: r1._id });
    await mkCase(oid(), oid(), { assignedTo: r2._id });
    const res = await request(app).get('/api/reviews').set('Authorization', tokenFor(r1));
    expect(res.status).toBe(200);
    expect(res.body.cases.length).toBe(1);
    expect(String(res.body.cases[0]._id)).toBe(String(mine._id));
  });

  it("opening another reviewer's case by URL is refused", async () => {
    const theirs = await mkCase(oid(), oid(), { assignedTo: r2._id });
    const res = await request(app).get(`/api/duplicates/${theirs._id}`).set('Authorization', tokenFor(r1));
    expect(res.status).toBe(403);
  });

  it("deciding another reviewer's case is refused and changes nothing", async () => {
    const theirs = await mkCase(oid(), oid(), { assignedTo: r2._id });
    const res = await request(app)
      .post(`/api/reviews/${theirs._id}/decision`)
      .set('Authorization', tokenFor(r1))
      .send({ decision: 'rejected' });
    expect(res.status).toBe(403);
    expect((await DuplicateCase.findById(theirs._id)).status).toBe('pending_review');
  });

  it('the owner can reject once; a second attempt is refused as already decided', async () => {
    const mine = await mkCase(oid(), oid(), { assignedTo: r1._id });
    const ok = await request(app).post(`/api/reviews/${mine._id}/decision`).set('Authorization', tokenFor(r1)).send({ decision: 'rejected' });
    expect(ok.status).toBe(200);
    const again = await request(app).post(`/api/reviews/${mine._id}/decision`).set('Authorization', tokenFor(r1)).send({ decision: 'rejected' });
    expect(again.status).toBe(409);
  });

  it('an analyst can assign work but cannot decide cases', async () => {
    const c = await mkCase(oid(), oid(), { assignedTo: r1._id });
    const decide = await request(app).post(`/api/reviews/${c._id}/decision`).set('Authorization', tokenFor(analyst)).send({ decision: 'rejected' });
    expect(decide.status).toBe(403);
    const run = await request(app).post('/api/assignments/run').set('Authorization', tokenFor(analyst));
    expect(run.status).toBe(200);
  });

  it('a reviewer cannot use the assignment endpoints', async () => {
    const res = await request(app).post('/api/assignments/run').set('Authorization', tokenFor(r1));
    expect(res.status).toBe(403);
  });
});

describe('escalation', () => {
  it('goes to a senior reviewer / admin, never back to the escalator', async () => {
    const c = await mkCase(oid(), oid(), { assignedTo: r1._id });
    const res = await request(app).post(`/api/reviews/${c._id}/decision`).set('Authorization', tokenFor(r1)).send({ decision: 'escalated' });
    expect(res.status).toBe(200);
    const after = await DuplicateCase.findById(c._id);
    expect(after.status).toBe('escalated');
    expect(String(after.assignedTo)).not.toBe(String(r1._id));
    expect([String(senior._id), String(admin._id)]).toContain(String(after.assignedTo));
  });

  it('the original reviewer can no longer open the escalated case', async () => {
    const c = await mkCase(oid(), oid(), { assignedTo: r1._id });
    await request(app).post(`/api/reviews/${c._id}/decision`).set('Authorization', tokenFor(r1)).send({ decision: 'escalated' });
    const res = await request(app).get(`/api/duplicates/${c._id}`).set('Authorization', tokenFor(r1));
    expect(res.status).toBe(403);
  });
});

describe('manual assignment and rebalance', () => {
  it('assigns exactly the requested number of cases to one reviewer', async () => {
    await Promise.all([1, 2, 3, 4, 5, 6, 7].map(() => mkCase()));
    const out = await svc.assignCountToReviewer({ toUserId: r1._id, count: 5, actor: analyst._id, actorName: 'Analyst' });
    expect(out.assigned).toBe(5);
    expect(await DuplicateCase.countDocuments({ assignedTo: r1._id })).toBe(5);
    expect(out.unassigned).toBe(2);
  });

  it('manual reassignment moves a related set together', async () => {
    const A = oid(), B = oid(), C = oid();
    const x = await mkCase(A, B, { assignedTo: r1._id });
    await mkCase(B, C, { assignedTo: r1._id });
    const out = await svc.reassignCases({ caseIds: [String(x._id)], toUserId: r2._id, actor: analyst._id, actorName: 'Analyst' });
    expect(out.moved).toBe(2);
    expect(await DuplicateCase.countDocuments({ assignedTo: r2._id })).toBe(2);
  });
});
