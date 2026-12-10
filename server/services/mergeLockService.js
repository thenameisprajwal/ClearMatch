/**
 * Merge lock — serialises identity-group mutations (link, merge, unlink, cannot-link).
 *
 * One global key. Throughput cost is acceptable because merges are rare compared with
 * scoring, and correctness (validate + write against the same state) matters more.
 * The lock expires automatically (LOCK_TTL_MS) so a crashed process cannot block forever.
 */
import { randomUUID } from 'crypto';
import MergeLock from '../models/MergeLock.js';

const LOCK_KEY = 'identity-groups';
const LOCK_TTL_MS = 30 * 1000;
const WAIT_TIMEOUT_MS = 20 * 1000;

export class MergeLockTimeoutError extends Error {
  constructor() {
    super('Could not obtain the identity-group lock in time. Try again.');
    this.name = 'MergeLockTimeoutError';
    this.code = 'MERGE_LOCK_TIMEOUT';
    this.status = 503;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tryAcquire(token, holder) {
  const now = new Date();
  try {
    const doc = await MergeLock.findOneAndUpdate(
      { _id: LOCK_KEY, $or: [{ token: null }, { expiresAt: { $lte: now } }] },
      { $set: { token, holder, expiresAt: new Date(now.getTime() + LOCK_TTL_MS) } },
      { upsert: true, new: true }
    );
    return doc && doc.token === token;
  } catch (err) {
    // Lock document exists and is held: the upsert collides on _id.
    if (err?.code === 11000) return false;
    throw err;
  }
}

/**
 * Run fn while holding the identity-group lock.
 * NOT re-entrant: never call withMergeLock from inside fn.
 */
export async function withMergeLock(holder, fn) {
  await MergeLock.init().catch(() => {});
  const token = randomUUID();
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  let delay = 5;

  while (!(await tryAcquire(token, holder))) {
    if (Date.now() > deadline) throw new MergeLockTimeoutError();
    await sleep(delay + Math.floor(Math.random() * delay));
    delay = Math.min(delay * 2, 100);
  }

  try {
    return await fn();
  } finally {
    await MergeLock.updateOne(
      { _id: LOCK_KEY, token },
      { $set: { token: null, holder: null, expiresAt: new Date(0) } }
    ).catch((e) => console.error('[MergeLock] release failed:', e.message));
  }
}
