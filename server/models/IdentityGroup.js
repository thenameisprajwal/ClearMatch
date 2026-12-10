
import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

const identityGroupSchema = new mongoose.Schema(
  {
    groupId: {
      type: String,
      unique: true,
      required: true,
      default: () => `GRP-${uuidv4().slice(0, 8).toUpperCase()}`
    },

    // Single source of truth for group membership.
    // Customer.identityGroupId must remain consistent with this array.
    customerIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer'
      }
    ],

    status: {
      type: String,
      enum: [
        'active',
        'under_review',
        'resolved',
        'disputed'
      ],
      default: 'active'
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },

    lastUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Prevent the same customer from appearing more than once in a group.
identityGroupSchema.pre('validate', function (next) {
  if (!Array.isArray(this.customerIds)) {
    return next(new Error('Identity group customerIds must be an array.'));
  }

  const customerIds = this.customerIds.map(id => id.toString());

  if (new Set(customerIds).size !== customerIds.length) {
    return next(
      new Error('An identity group cannot contain duplicate customers.')
    );
  }

  next();
});

identityGroupSchema.index({ customerIds: 1 });
identityGroupSchema.index({ status: 1 });

const IdentityGroup = mongoose.model(
  'IdentityGroup',
  identityGroupSchema
);

export default IdentityGroup;
