import AuditLog from '../models/AuditLog.js';

/**
 * Write an audit log entry.
 *
 * @param {object} opts
 * @param {boolean} [opts.throwOnFailure=false] - If true, throws instead of swallowing errors.
 *   Set this for critical operations (linking, unlinking, approvals) where a missing audit
 *   record would be a data-integrity problem.
 * @param {object} [opts.session] - Optional MongoDB session for transactional audit writes.
 *   When provided, the audit write participates in the same transaction.
 */
export async function logAudit({
  actor = null,
  actorName = 'System',
  action,
  affectedCustomers = [],
  affectedGroup = null,
  affectedCase = null,
  affectedBatch = null,
  previousState = null,
  newState = null,
  reason = null,
  metadata = null,
  throwOnFailure = false,
  session = null,
}) {
  try {
    const doc = {
      actor,
      actorName,
      action,
      affectedCustomers,
      affectedGroup,
      affectedCase,
      affectedBatch,
      previousState,
      newState,
      reason,
      metadata,
    };
    if (session) {
      await AuditLog.create([doc], { session });
    } else {
      await AuditLog.create(doc);
    }
  } catch (err) {
    console.error('[AuditService] Failed to write audit log:', err.message);
    if (throwOnFailure) {
      throw err;
    }
  }
}

/**
 * Write a critical audit log entry that MUST succeed.
 * Throws if the audit write fails. Use for link/unlink/approve/reject operations.
 * Pass session for transactional operations.
 */
export async function logAuditCritical(opts) {
  return logAudit({ ...opts, throwOnFailure: true });
}


/**
 * Write several audit entries in ONE insertMany so they succeed or fail together.
 * Used by link/unlink so audit records are never half-written.
 * Pass session to join a transaction. Throws on failure (critical by default).
 */
export async function logAuditBatch(entries, { session = null, throwOnFailure = true } = {}) {
  if (!entries || entries.length === 0) return;
  try {
    const docs = entries.map((e) => ({
      actor: e.actor ?? null,
      actorName: e.actorName ?? 'System',
      action: e.action,
      affectedCustomers: e.affectedCustomers ?? [],
      affectedGroup: e.affectedGroup ?? null,
      affectedCase: e.affectedCase ?? null,
      affectedBatch: e.affectedBatch ?? null,
      previousState: e.previousState ?? null,
      newState: e.newState ?? null,
      reason: e.reason ?? null,
      metadata: e.metadata ?? null,
    }));
    await AuditLog.insertMany(docs, session ? { session, ordered: true } : { ordered: true });
  } catch (err) {
    console.error('[AuditService] Failed to write audit batch:', err.message);
    if (throwOnFailure) throw err;
  }
}
