/**
 * Dashboard controller — real database statistics, never hardcoded.
 */

import Customer from '../models/Customer.js';
import DuplicateCase from '../models/DuplicateCase.js';
import IdentityGroup from '../models/IdentityGroup.js';
import ImportBatch from '../models/ImportBatch.js';
import GoldenRecord from '../models/GoldenRecord.js';

/**
 * GET /api/dashboard/stats
 * Returns real statistics from the database.
 */
export const getDashboardStats = async (req, res, next) => {
  try {
    const [
      totalCustomers,
      totalBatches,
      totalGroups,
      totalGoldenRecords,
      pendingReviewCount,
      autoLinkedCount,
      approvedCount,
      rejectedCount,
      batchStatusCounts,
      recentBatches,
    ] = await Promise.all([
      Customer.countDocuments({}),
      ImportBatch.countDocuments({}),
      IdentityGroup.countDocuments({}),
      GoldenRecord.countDocuments({}),
      DuplicateCase.countDocuments({ status: 'pending_review' }),
      DuplicateCase.countDocuments({ status: 'auto_linked' }),
      DuplicateCase.countDocuments({ status: 'approved' }),
      DuplicateCase.countDocuments({ status: 'rejected' }),
      ImportBatch.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      ImportBatch.find({})
        .sort({ createdAt: -1 })
        .limit(5)
        .populate('uploadedBy', 'name')
        .lean(),
    ]);

    // Format batch status counts as an object
    const batchStatusMap = {};
    for (const { _id, count } of batchStatusCounts) {
      batchStatusMap[_id] = count;
    }

    return res.json({
      success: true,
      stats: {
        customers: { total: totalCustomers },
        batches: {
          total: totalBatches,
          byStatus: batchStatusMap,
        },
        identityGroups: { total: totalGroups },
        goldenRecords: { total: totalGoldenRecords },
        duplicateCases: {
          pendingReview: pendingReviewCount,
          autoLinked: autoLinkedCount,
          approved: approvedCount,
          rejected: rejectedCount,
          total: pendingReviewCount + autoLinkedCount + approvedCount + rejectedCount,
        },
        recentBatches,
      },
    });
  } catch (error) {
    next(error);
  }
};
