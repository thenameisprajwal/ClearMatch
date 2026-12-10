import mongoose from 'mongoose';

/**
 * CannotLink — a persistent "these two customers are DIFFERENT people" constraint.
 *
 * Created ONLY by an explicit reviewer decision (see reviewController 'rejected').
 * System-generated rejections (decisionEngine 'rejected') never create a row here.
 *
 * Rows are never deleted by unlink / reversal / re-import. A row can only be
 * revoked deliberately (revokedAt set) — nothing in the codebase does this today.
 *
 * Pair is stored in canonical order (smaller ObjectId string first) so one pair = one row.
 */
const cannotLinkSchema = new mongoose.Schema(
  {
    customerA: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerB: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },

    source: {
      type: String,
      enum: ['reviewer_decision'],
      default: 'reviewer_decision'
    },

    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'DuplicateCase', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdByName: { type: String, default: null },
    reason: { type: String, default: null },

    // Soft-revocation only; never hard-deleted.
    revokedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

cannotLinkSchema.pre('validate', function (next) {
  if (this.customerA && this.customerB && String(this.customerA) === String(this.customerB)) {
    return next(new Error('A cannot-link constraint needs two different customers.'));
  }
  if (this.customerA && this.customerB && String(this.customerA) > String(this.customerB)) {
    const tmp = this.customerA;
    this.customerA = this.customerB;
    this.customerB = tmp;
  }
  next();
});

cannotLinkSchema.index({ customerA: 1, customerB: 1 }, { unique: true });
cannotLinkSchema.index({ customerB: 1 });

const CannotLink = mongoose.model('CannotLink', cannotLinkSchema);
export default CannotLink;
