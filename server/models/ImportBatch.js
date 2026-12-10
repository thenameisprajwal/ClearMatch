
import mongoose from 'mongoose';

const VALID_STATUSES = [
  'uploaded',
  'validating',
  'ingesting',
  'normalizing',
  'blocking',
  'scoring',
  'deciding',
  'complete',
  'failed'
];

const rowErrorSchema = new mongoose.Schema(
  {
    rowNumber: {
      type: Number,
      required: true,
      min: 1
    },

    rawData: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },

    error: {
      type: String,
      required: true,
      trim: true
    }
  },
  { _id: false }
);

const importBatchSchema = new mongoose.Schema(
  {
    filename: {
      type: String,
      required: true,
      trim: true
    },

    sourceSystem: {
      type: String,
      enum: [
        'Branch',
        'Website',
        'Mobile',
        'LoanOrigination',
        'Legacy',
        'Manual'
      ],
      required: true
    },

    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },

    status: {
      type: String,
      enum: VALID_STATUSES,
      default: 'uploaded'
    },

    processingStage: {
      type: String,
      default: 'uploaded'
    },

    // Import counters.
    totalRows: {
      type: Number,
      default: 0,
      min: 0
    },

    successRows: {
      type: Number,
      default: 0,
      min: 0
    },

    failedRows: {
      type: Number,
      default: 0,
      min: 0
    },

    skippedRows: {
      type: Number,
      default: 0,
      min: 0
    },

    // Pipeline metrics.
    candidatePairs: {
      type: Number,
      default: 0,
      min: 0
    },

    casesForReview: {
      type: Number,
      default: 0,
      min: 0
    },

    autoLinked: {
      type: Number,
      default: 0,
      min: 0
    },

    rejectedPairs: {
      type: Number,
      default: 0,
      min: 0
    },

    // Row-level validation failures.
    rowErrors: {
      type: [rowErrorSchema],
      default: []
    },

    errorMessage: {
      type: String,
      default: null
    },

    completedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Validate counter consistency.
importBatchSchema.pre('validate', function (next) {
  const counters = [
    'totalRows',
    'successRows',
    'failedRows',
    'skippedRows',
    'candidatePairs',
    'casesForReview',
    'autoLinked',
    'rejectedPairs'
  ];

  for (const field of counters) {
    const value = this[field];

    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0
    ) {
      return next(
        new Error(`${field} must be a non-negative number.`)
      );
    }
  }

  if (this.status === 'complete' && !this.completedAt) {
    this.completedAt = new Date();
  }

  next();
});

// Indexes.
importBatchSchema.index({ uploadedBy: 1 });
importBatchSchema.index({ status: 1 });
importBatchSchema.index({ createdAt: -1 });

const ImportBatch = mongoose.model(
  'ImportBatch',
  importBatchSchema
);

export default ImportBatch;
