
import mongoose from 'mongoose';

export const VALID_SOURCE_SYSTEMS = [
  'Branch',
  'Website',
  'Mobile',
  'LoanOrigination',
  'Legacy',
  'Manual'
];

const ucicVerificationSchema = new mongoose.Schema(
  {
    isVerified: {
      type: Boolean,
      default: false
    },

    verificationSource: {
      type: String,
      enum: [
        'KYC_Portal',
        'Core_Banking',
        'Branch_Manual',
        'Digital_Onboarding',
        'Legacy_Import',
        null
      ],
      default: null
    },

    verifiedAt: {
      type: Date,
      default: null
    },

    verifiedBy: {
      type: String,
      default: null
    }
  },
  { _id: false }
);

const customerSchema = new mongoose.Schema(
  {
    // Unique only within its source system.
    customerId: {
      type: String,
      required: true,
      trim: true
    },

    sourceSystem: {
      type: String,
      enum: {
        values: VALID_SOURCE_SYSTEMS,
        message:
          'Invalid sourceSystem "{VALUE}". Must be one of: ' +
          VALID_SOURCE_SYSTEMS.join(', ')
      },
      required: true,
      trim: true
    },

    importBatchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportBatch',
      default: null
    },

    identityGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IdentityGroup',
      default: null
    },

    // Original source values.
    // These must be preserved independently of normalization.
    original: {
      name: {
        type: String,
        default: null
      },
      dob: {
        type: String,
        default: null
      },
      phone: {
        type: String,
        default: null
      },
      email: {
        type: String,
        default: null
      },
      address: {
        type: String,
        default: null
      },
      ucic: {
        type: String,
        default: null
      }
    },

    // Normalized values used for comparison and matching.
    normalized: {
      firstName: {
        type: String,
        default: null
      },
      lastName: {
        type: String,
        default: null
      },
      fullName: {
        type: String,
        default: null
      },
      dob: {
        type: String,
        default: null
      },
      phone: {
        type: String,
        default: null
      },
      email: {
        type: String,
        default: null
      },
      addressLine: {
        type: String,
        default: null
      },
      city: {
        type: String,
        default: null
      },
      state: {
        type: String,
        default: null
      },
      pincode: {
        type: String,
        default: null
      }
    },

    // Canonical normalized UCIC.
    ucic: {
      type: String,
      default: null,
      trim: true
    },

    ucicVerification: {
      type: ucicVerificationSchema,
      default: () => ({})
    },

    kycStatus: {
      type: String,
      enum: [
        'Completed',
        'Pending',
        'Failed',
        'NotApplicable'
      ],
      default: 'Pending'
    },

    createdYear: {
      type: Number,
      default: null,
      min: 1800,
      max: 2200
    },

    // Candidate-generation keys.
    blockingKeys: {
      type: [String],
      default: []
    },

    normalizationStatus: {
      type: String,
      enum: ['pending', 'completed', 'failed'],
      default: 'pending'
    }
  },
  {
    timestamps: true,
    minimize: false
  }
);

// Prevent empty identifiers.
customerSchema.pre('validate', function (next) {
  if (!this.customerId || !this.customerId.trim()) {
    return next(new Error('Customer ID cannot be empty.'));
  }

  if (!this.sourceSystem || !this.sourceSystem.trim()) {
    return next(new Error('Source system is required.'));
  }

  if (this.ucicVerification?.isVerified) {
    if (!this.ucic) {
      return next(
        new Error('A verified UCIC must have a canonical UCIC value.')
      );
    }

    if (
      !this.ucicVerification.verificationSource ||
      !this.ucicVerification.verifiedAt
    ) {
      return next(
        new Error(
          'Verified UCIC requires verification source and verification date.'
        )
      );
    }
  }

  next();
});

// Unique customer identifier within a source system.
customerSchema.index(
  { sourceSystem: 1, customerId: 1 },
  { unique: true }
);

// Pipeline and lookup indexes.
customerSchema.index({ blockingKeys: 1 });
customerSchema.index({ identityGroupId: 1 });
customerSchema.index({ 'normalized.phone': 1 });
customerSchema.index({ 'normalized.email': 1 });
customerSchema.index({ ucic: 1 });
customerSchema.index({ sourceSystem: 1 });
customerSchema.index({ importBatchId: 1 });
customerSchema.index({ normalizationStatus: 1 });

const Customer = mongoose.model('Customer', customerSchema);

export default Customer;
