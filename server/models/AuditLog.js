
import mongoose from 'mongoose';

export const AUDIT_ACTIONS = [
  'USER_LOGIN',
  'CSV_UPLOADED',
  'CUSTOMER_INGESTED',
  'NORMALIZATION_COMPLETED',
  'BLOCKING_COMPLETED',
  'SCORING_COMPLETED',
  'CASE_AUTO_LINKED',
  'CASE_AUTO_LINK_FAILED',
  'CASE_APPROVED',
  'CASE_REJECTED',
  'CASE_ESCALATED',
  'CASE_KEPT_PENDING',
  'CASES_ASSIGNED',
  'CASE_REASSIGNED',
  'CASES_RELEASED',
  'CASES_REBALANCED',
  'IDENTITY_GROUP_CREATED',
  'IDENTITY_GROUP_MERGED',
  'CUSTOMER_LINKED',
  'CUSTOMER_UNLINKED',
  'GROUP_MERGE_BLOCKED',
  'GROUP_MERGE_FAILED',
  'CANNOT_LINK_RECORDED',
  'GOLDEN_RECORD_UPDATED',
  'PIPELINE_STARTED',
  'PIPELINE_COMPLETED',
  'PIPELINE_FAILED'
];

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    actorName: {
      type: String,
      default: 'System',
      trim: true
    },

    action: {
      type: String,
      enum: {
        values: AUDIT_ACTIONS,
        message: 'Invalid audit action: {VALUE}'
      },
      required: true
    },

    affectedCustomers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer'
      }
    ],

    affectedGroup: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IdentityGroup',
      default: null
    },

    affectedCase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DuplicateCase',
      default: null
    },

    affectedBatch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportBatch',
      default: null
    },

    previousState: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },

    newState: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },

    reason: {
      type: String,
      default: null
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Audit indexes.
auditLogSchema.index({ actor: 1 });
auditLogSchema.index({ action: 1 });
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ affectedCustomers: 1 });
auditLogSchema.index({ affectedCase: 1 });
auditLogSchema.index({ affectedGroup: 1 });
auditLogSchema.index({ affectedBatch: 1 });

const AuditLog = mongoose.model(
  'AuditLog',
  auditLogSchema
);

export default AuditLog;
