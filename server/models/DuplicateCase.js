
import mongoose from 'mongoose';

const fieldScoreSchema = new mongoose.Schema(
  {
    score: {
      type: Number,
      default: null
    },

    explanation: {
      type: String,
      default: null
    },

    contradiction: {
      type: Boolean,
      default: false
    }
  },
  { _id: false }
);

const duplicateCaseSchema = new mongoose.Schema(
  {
    customerA: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true
    },

    customerB: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true
    },

    importBatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportBatch',
      default: null
    },

    overallScore: {
      type: Number,
      required: true,
      validate: {
        validator: Number.isFinite,
        message: 'Overall score must be a finite number.'
      }
    },

    fieldScores: {
      name: {
        type: fieldScoreSchema,
        default: () => ({})
      },

      dob: {
        type: fieldScoreSchema,
        default: () => ({})
      },

      phone: {
        type: fieldScoreSchema,
        default: () => ({})
      },

      email: {
        type: fieldScoreSchema,
        default: () => ({})
      },

      address: {
        type: fieldScoreSchema,
        default: () => ({})
      },

      ucic: {
        type: fieldScoreSchema,
        default: () => ({})
      }
    },

    // Store the weights used at comparison time.
    weights: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },

    // Store each field's contribution to the final score.
    contributions: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },

    matchingEvidence: {
      type: [String],
      default: []
    },

    conflictingEvidence: {
      type: [String],
      default: []
    },

    unavailableEvidence: {
      type: [String],
      default: []
    },

    reasonCodes: {
      type: [String],
      default: []
    },

    status: {
      type: String,
      enum: [
        'pending_review',
        'auto_linked',
        'approved',
        'rejected',
        'escalated'
      ],
      default: 'pending_review'
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    reviewedAt: {
      type: Date,
      default: null
    },

    reviewerComment: {
      type: String,
      default: null
    },

    // Set on reviewer 'rejected' decisions. true  = reviewer confirmed these are DIFFERENT people
    // (creates a persistent cannot-link). false = rejected for another reason (no cannot-link).
    // null = legacy / system decision. System rejections never set this.
    differentPersonConfirmed: {
      type: Boolean,
      default: null
    },

    identityGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IdentityGroup',
      default: null
    },

    // ── Assignment: exactly ONE owner per open case ─────────────────────
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    assignedAt: {
      type: Date,
      default: null
    },

    // null = assigned automatically by the system
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    // Short-lived lock taken while a decision is being processed.
    lockedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    lockedAt: {
      type: Date,
      default: null
    },

    escalatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    escalatedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Validate pair integrity and score data.
duplicateCaseSchema.pre('validate', function (next) {
  if (
    this.customerA &&
    this.customerB &&
    this.customerA.toString() === this.customerB.toString()
  ) {
    return next(
      new Error('A duplicate case cannot compare a customer with itself.')
    );
  }

  if (!Number.isFinite(this.overallScore)) {
    return next(
      new Error('Duplicate case overallScore must be a finite number.')
    );
  }

  const fields = [
    'name',
    'dob',
    'phone',
    'email',
    'address',
    'ucic'
  ];

  for (const field of fields) {
    const fieldScore = this.fieldScores?.[field]?.score;

    if (
      fieldScore !== null &&
      fieldScore !== undefined &&
      !Number.isFinite(fieldScore)
    ) {
      return next(
        new Error(`Invalid score for field: ${field}`)
      );
    }
  }

  next();
});

// Prevent duplicate cases for the same ordered customer pair.
// The pipeline must consistently order customerA/customerB
// before creating a case.
duplicateCaseSchema.index(
  { customerA: 1, customerB: 1 },
  { unique: true }
);

duplicateCaseSchema.index({ status: 1 });
duplicateCaseSchema.index({ overallScore: -1 });
duplicateCaseSchema.index({ importBatchId: 1 });
duplicateCaseSchema.index({ reviewedBy: 1 });
duplicateCaseSchema.index({ identityGroupId: 1 });
duplicateCaseSchema.index({ assignedTo: 1, status: 1 });

const DuplicateCase = mongoose.model(
  'DuplicateCase',
  duplicateCaseSchema
);

export default DuplicateCase;
