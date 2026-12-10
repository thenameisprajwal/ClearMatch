/**
 * Golden Record controller.
 */

import GoldenRecord from '../models/GoldenRecord.js';

/**
 * GET /api/golden-records/:id
 * Returns the GoldenRecord for an identity group.
 * :id can be either the GoldenRecord's own _id or the identityGroupId.
 */
export const getGoldenRecord = async (req, res, next) => {
  try {
    const id = req.params.id;

    // Try by own _id first, then by identityGroupId
    let record = await GoldenRecord.findById(id)
      .populate('identityGroupId', 'groupId status customerIds')
      .populate('name.sourceCustomerId', 'customerId sourceSystem')
      .populate('dob.sourceCustomerId', 'customerId sourceSystem')
      .populate('phone.sourceCustomerId', 'customerId sourceSystem')
      .populate('email.sourceCustomerId', 'customerId sourceSystem')
      .populate('address.sourceCustomerId', 'customerId sourceSystem')
      .populate('ucic.sourceCustomerId', 'customerId sourceSystem');

    if (!record) {
      record = await GoldenRecord.findOne({ identityGroupId: id })
        .populate('identityGroupId', 'groupId status customerIds')
        .populate('name.sourceCustomerId', 'customerId sourceSystem')
        .populate('dob.sourceCustomerId', 'customerId sourceSystem')
        .populate('phone.sourceCustomerId', 'customerId sourceSystem')
        .populate('email.sourceCustomerId', 'customerId sourceSystem')
        .populate('address.sourceCustomerId', 'customerId sourceSystem')
        .populate('ucic.sourceCustomerId', 'customerId sourceSystem');
    }

    if (!record) {
      return res.status(404).json({ success: false, message: 'Golden record not found' });
    }

    return res.json({ success: true, goldenRecord: record });
  } catch (error) {
    next(error);
  }
};
