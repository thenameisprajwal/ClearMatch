
import mongoose from 'mongoose';

const attributedFieldSchema = new mongoose.Schema(
  {
    value: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },

    sourceCustomerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null
    },

    sourceCustomerExternalId: {
      type: String,
      default: null
    }
  },
  {
    _id: false
  }
);

const goldenRecordSchema = new mongoose.Schema(
  {
    identityGroupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'IdentityGroup',
      required: true,
      unique: true
    },

    // Each field retains the value and its original source.
    name: {
      type: attributedFieldSchema,
      default: () => ({})
    },

    dob: {
      type: attributedFieldSchema,
      default: () => ({})
    },

    phone: {
      type: attributedFieldSchema,
      default: () => ({})
    },

    email: {
      type: attributedFieldSchema,
      default: () => ({})
    },

    address: {
      type: attributedFieldSchema,
      default: () => ({})
    },

    ucic: {
      type: attributedFieldSchema,
      default: () => ({})
    },

    memberCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'GoldenRecord memberCount must be an integer.'
      }
    },

    computedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

// Validate source attribution.
goldenRecordSchema.pre('validate', function (next) {
  const fields = [
    'name',
    'dob',
    'phone',
    'email',
    'address',
    'ucic'
  ];

  for (const field of fields) {
    const attributedField = this[field];

    if (!attributedField) continue;

    if (
      attributedField.sourceCustomerExternalId &&
      !attributedField.sourceCustomerId
    ) {
      return next(
        new Error(
          `${field} attribution requires a sourceCustomerId.`
        )
      );
    }
  }

  next();
});

// One GoldenRecord per IdentityGroup.
const GoldenRecord = mongoose.model(
  'GoldenRecord',
  goldenRecordSchema
);

export default GoldenRecord;
