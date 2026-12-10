/**
 * Pipeline orchestrator — coordinates all stages of the identity resolution pipeline.
 *
 * Stages:
 *  uploaded → validating → ingesting → normalizing → blocking → scoring → deciding → complete
 *
 * Scale note: This implementation loads customers into memory for blocking.
 * For large datasets (>100k customers), blocking should be done via indexed DB queries.
 * Current implementation is suitable for datasets up to ~50k customers.
 */

import fs from 'fs';
import path from 'path';
import Customer from '../models/Customer.js';
import ImportBatch from '../models/ImportBatch.js';
import DuplicateCase from '../models/DuplicateCase.js';
import { parseCSV } from './csvParser.js';
import { normalizeCustomer } from './normalization.js';
import { normalizeUcic } from './normalization.js';
import { generateBlockingKeys, generateCrossMatchPairs } from './blocking.js';
import { scoreCandidate } from './scoring.js';
import { decide } from './decisionEngine.js';
import { linkCustomers, GroupMergeBlockedError } from './resolutionService.js';
import { logAudit, logAuditCritical } from './auditService.js';
import { getConfig } from '../config/pipelineConfig.js';

/**
 * Update ImportBatch status and stage atomically.
 */
async function updateBatchStatus(batchId, status, extra = {}) {
  return ImportBatch.findByIdAndUpdate(
    batchId,
    { $set: { status, processingStage: status, ...extra } },
    { new: true }
  );
}

/**
 * Run the full pipeline asynchronously.
 * This function does not throw — it catches errors and marks the batch as failed.
 *
 * @param {string} batchId - ImportBatch _id
 * @param {string} filePath - Absolute path to the uploaded CSV file
 * @param {string} sourceSystem - Source system for all rows in the file
 * @param {object} uploader - { _id, name } of the User who uploaded
 */
export async function runPipeline(batchId, filePath, sourceSystem, uploader) {
  const actorId = uploader._id;
  const actorName = uploader.name || 'System';

  await logAudit({
    actor: actorId,
    actorName,
    action: 'PIPELINE_STARTED',
    affectedBatch: batchId,
    metadata: { batchId, sourceSystem, filePath },
  });

  try {
    // ── Stage: validating ──────────────────────────────────────────────────
    await updateBatchStatus(batchId, 'validating');

    let fileContent;
    try {
      fileContent = fs.readFileSync(filePath);
    } catch (err) {
      throw new Error(`Cannot read uploaded file: ${err.message}`);
    }

    let parsedResult;
    try {
      parsedResult = parseCSV(fileContent, sourceSystem);
    } catch (err) {
      throw new Error(`CSV parsing failed: ${err.message}`);
    }

    const { rows: validRows, errors: parseErrors } = parsedResult;
    const totalRows = validRows.length + parseErrors.length;

    await ImportBatch.findByIdAndUpdate(batchId, {
      $set: {
        totalRows,
        failedRows: parseErrors.length,
        rowErrors: parseErrors,
      },
    });

    // ── Stage: ingesting ───────────────────────────────────────────────────
    await updateBatchStatus(batchId, 'ingesting');

    const ingestedCustomerIds = []; // Mongo _ids of newly inserted customers
    let successRows = 0;
    let skippedRows = 0;
    const ingestErrors = [...parseErrors];

    for (const row of validRows) {
      try {
        const original = {
          name: row.name || null,
          dob: row.dob || null,
          phone: row.phone || null,
          email: row.email || null,
          address: row.address || null,
          ucic: row.ucic || null,
        };

        // Idempotent upsert: if the customer already exists (same sourceSystem+customerId),
        // do NOT overwrite original data. Skip entirely — do not re-normalize or re-match.
        const existing = await Customer.findOne({
          sourceSystem: row.sourceSystem,
          customerId: row.customerId,
        });

        if (existing) {
          // Already exists — count as skipped (not a failure, not a new ingestion).
          // IMPORTANT: Do NOT add to ingestedCustomerIds. Existing customers must not
          // be re-normalized or treated as newly ingested candidates this batch.
          skippedRows++;
          continue;
        }

        // Parse UCIC verification metadata from CSV row
        const ucicVerification = {
          isVerified: row.ucicVerified === true,
          verificationSource: row.ucicVerificationSource || null,
          verifiedAt: row.ucicVerified ? new Date() : null,
          verifiedBy: row.ucicVerified ? (actorName || 'CSV_Import') : null,
        };

        // Validate ucicVerificationSource enum
        const validSources = ['KYC_Portal', 'Core_Banking', 'Branch_Manual', 'Digital_Onboarding', 'Legacy_Import'];
        if (ucicVerification.verificationSource && !validSources.includes(ucicVerification.verificationSource)) {
          ucicVerification.verificationSource = null;
        }

        const customer = await Customer.create({
          customerId: row.customerId,
          sourceSystem: row.sourceSystem,
          importBatchId: batchId,
          original,
          ucicVerification,
          kycStatus: row.kycStatus || 'Pending',
          createdYear: row.createdYear || null,
          normalizationStatus: 'pending',
        });

        ingestedCustomerIds.push(customer._id);
        successRows++;

        await logAudit({
          actor: actorId,
          actorName,
          action: 'CUSTOMER_INGESTED',
          affectedCustomers: [customer._id],
          affectedBatch: batchId,
          newState: { customerId: customer.customerId, sourceSystem: customer.sourceSystem },
        });

      } catch (err) {
        // Handle duplicate-key race: another concurrent import inserted the same
        // (sourceSystem, customerId) between our findOne check and create. Count as skipped.
        if (err.code === 11000 || (err.name === 'MongoServerError' && err.code === 11000)) {
          skippedRows++;
          continue;
        }
        // Row-level error
        ingestErrors.push({
          rowNumber: null,
          rawData: row,
          error: `Ingestion error: ${err.message}`,
        });
      }
    }

    const totalFailed = ingestErrors.length;
    await ImportBatch.findByIdAndUpdate(batchId, {
      $set: {
        successRows,
        skippedRows,
        failedRows: totalFailed,
        rowErrors: ingestErrors,
      },
    });

    // ── Stage: normalizing ─────────────────────────────────────────────────
    await updateBatchStatus(batchId, 'normalizing');

    const config = getConfig();
    const normalizedCustomers = [];

    for (const customerId of ingestedCustomerIds) {
      try {
        const customer = await Customer.findById(customerId);
        if (!customer) continue;

        const normResult = normalizeCustomer(customer, config.dateFormat);
        const canonicalUcic = normResult.ucic; // from normalizeUcic(original.ucic)

        const normalizedData = {
          firstName: normResult.firstName,
          lastName: normResult.lastName,
          fullName: normResult.fullName,
          dob: normResult.dob,
          phone: normResult.phone,
          email: normResult.email,
          addressLine: normResult.addressLine,
          city: normResult.city,
          state: normResult.state,
          pincode: normResult.pincode,
        };

        await Customer.findByIdAndUpdate(customerId, {
          $set: {
            normalized: normalizedData,
            ucic: canonicalUcic,
            normalizationStatus: 'completed',
          },
        });

        // Re-fetch with normalized data for blocking
        const updated = await Customer.findById(customerId);
        normalizedCustomers.push(updated);

      } catch (err) {
        console.error(`[Pipeline] Normalization error for customer ${customerId}:`, err.message);
        await Customer.findByIdAndUpdate(customerId, {
          $set: { normalizationStatus: 'failed' },
        });
      }
    }

    await logAudit({
      actor: actorId,
      actorName,
      action: 'NORMALIZATION_COMPLETED',
      affectedBatch: batchId,
      metadata: { normalized: normalizedCustomers.length },
    });

    // ── Stage: blocking ────────────────────────────────────────────────────
    await updateBatchStatus(batchId, 'blocking');

    // Generate blocking keys for all newly normalized customers
    for (const customer of normalizedCustomers) {
      const keys = generateBlockingKeys(customer);
      if (keys.length > 0) {
        await Customer.findByIdAndUpdate(customer._id, { $set: { blockingKeys: keys } });
      }
    }

    // Load existing customers from previous batches for cross-batch matching.
    // Scale note: This loads all eligible customers. For large datasets,
    // use an index-based approach querying per blocking key.
    const newCustomerIds = new Set(normalizedCustomers.map((c) => String(c._id)));
    const existingCustomers = await Customer.find({
      _id: { $nin: normalizedCustomers.map((c) => c._id) },
      normalizationStatus: 'completed',
    }).lean();

    // Re-fetch new customers after blocking key update
    const updatedNewCustomers = await Customer.find({
      _id: { $in: normalizedCustomers.map((c) => c._id) },
    }).lean();

    const rawPairs = generateCrossMatchPairs(updatedNewCustomers, existingCustomers);

    await logAudit({
      actor: actorId,
      actorName,
      action: 'BLOCKING_COMPLETED',
      affectedBatch: batchId,
      metadata: { candidatePairs: rawPairs.length },
    });

    // ── Stage: scoring ─────────────────────────────────────────────────────
    await updateBatchStatus(batchId, 'scoring');

    // Build a lookup map for all customers involved in pairs
    const allCustomerIds = new Set();
    for (const [a, b] of rawPairs) {
      allCustomerIds.add(a);
      allCustomerIds.add(b);
    }

    const customerDocs = await Customer.find({ _id: { $in: [...allCustomerIds] } }).lean();
    const customerMap = new Map(customerDocs.map((c) => [String(c._id), c]));

    let casesCreated = 0;
    const casesForReview = [];
    let autoLinkedCount = 0;
    let rejectedPairs = 0;

    // ── Stage: deciding ────────────────────────────────────────────────────
    for (const [idA, idB] of rawPairs) {
      const custA = customerMap.get(idA);
      const custB = customerMap.get(idB);

      if (!custA || !custB) continue;

      // Canonical pair ordering (smaller _id first)
      const [canonA, canonB] = String(custA._id) < String(custB._id)
        ? [custA, custB]
        : [custB, custA];

      // Check if case already exists (idempotency)
      const existingCase = await DuplicateCase.findOne({
        customerA: canonA._id,
        customerB: canonB._id,
      });
      if (existingCase) {
        continue; // Don't re-score existing cases
      }

      // Score the pair
      const scoringResult = scoreCandidate(canonA, canonB, config);

      // Decision
      const decision = decide(scoringResult, config);

      // Create the DuplicateCase
      const dupCase = await DuplicateCase.create({
        customerA: canonA._id,
        customerB: canonB._id,
        importBatchId: batchId,
        overallScore: scoringResult.overallScore,
        fieldScores: scoringResult.fieldScores,
        weights: scoringResult.weights,
        contributions: scoringResult.contributions,
        matchingEvidence: scoringResult.matchingEvidence,
        conflictingEvidence: scoringResult.conflictingEvidence,
        unavailableEvidence: scoringResult.unavailableEvidence,
        reasonCodes: decision.reasonCodes,
        status: decision.status,
      });

      casesCreated++;

      await logAudit({
        actor: actorId,
        actorName,
        action: 'SCORING_COMPLETED',
        affectedCustomers: [canonA._id, canonB._id],
        affectedCase: dupCase._id,
        affectedBatch: batchId,
        newState: {
          overallScore: scoringResult.overallScore,
          decision: decision.status,
          reasonCodes: decision.reasonCodes,
        },
      });

      if (decision.status === 'auto_linked') {
        // Link customers automatically.
        // If linkCustomers() fails partway through, it throws and we catch it below.
        // The DuplicateCase is downgraded to pending_review and the reason is recorded.
        // linkCustomers() is designed to be atomic (via MongoDB transactions where available),
        // so a failure should leave no partial IdentityGroup membership.
        try {
          const { group } = await linkCustomers(
            canonA._id,
            canonB._id,
            actorId,
            actorName,
            dupCase._id,
            { mode: 'automatic' } // strict: any block or contradiction leaves the case for review
          );

          // Update the case with the identity group
          await DuplicateCase.findByIdAndUpdate(dupCase._id, {
            $set: { identityGroupId: group._id },
          });

          autoLinkedCount++;

          await logAudit({
            actor: actorId,
            actorName,
            action: 'CASE_AUTO_LINKED',
            affectedCustomers: [canonA._id, canonB._id],
            affectedCase: dupCase._id,
            affectedGroup: group._id,
            affectedBatch: batchId,
            newState: { overallScore: scoringResult.overallScore, groupId: group.groupId },
          });

        } catch (linkErr) {
          console.error(`[Pipeline] Auto-link failed for case ${dupCase._id}:`, linkErr.message);

          // Downgrade to pending_review, preserving original scoring evidence.
          // The AUTO_LINK_FAILED reason code is added so reviewers understand why
          // an otherwise high-confidence pair needs human review.
          // Group-validation refusals get specific reason codes; technical failures keep AUTO_LINK_FAILED.
          const blocked = linkErr instanceof GroupMergeBlockedError;
          await DuplicateCase.findByIdAndUpdate(dupCase._id, {
            $set: { status: 'pending_review' },
            $addToSet: {
              reasonCodes: {
                $each: blocked
                  ? ['AUTO_LINK_BLOCKED_BY_GROUP_VALIDATION', ...linkErr.reasonCodes]
                  : ['AUTO_LINK_FAILED'],
              },
            },
          });
          casesForReview.push(dupCase._id);

          // Audit the auto-link failure — non-critical (batch continues regardless)
          await logAudit({
            actor: actorId,
            actorName,
            action: 'CASE_AUTO_LINK_FAILED',
            affectedCustomers: [canonA._id, canonB._id],
            affectedCase: dupCase._id,
            affectedBatch: batchId,
            metadata: {
              error: linkErr.message,
              originalScore: scoringResult.overallScore,
              ...(blocked ? { reasonCodes: linkErr.reasonCodes } : {}),
            },
          });
        }

      } else if (decision.status === 'pending_review') {
        casesForReview.push(dupCase._id);
      } else {
        // rejected_pair or other non-review non-link outcome
        rejectedPairs++;
      }
    }

    // ── Complete ───────────────────────────────────────────────────────────
    await updateBatchStatus(batchId, 'deciding'); // Brief stage before complete
    await updateBatchStatus(batchId, 'complete', {
      candidatePairs: rawPairs.length,
      casesForReview: casesForReview.length,
      autoLinked: autoLinkedCount,
      rejectedPairs,              // actual count — not hardcoded
      completedAt: new Date(),
    });

    // Pending cases are left UNASSIGNED on purpose: an Admin or Analyst assigns them
    // to reviewers from the Assignments screen.

    await logAudit({
      actor: actorId,
      actorName,
      action: 'PIPELINE_COMPLETED',
      affectedBatch: batchId,
      newState: {
        successRows,
        skippedRows,
        failedRows: totalFailed,
        casesCreated,
        candidatePairs: rawPairs.length,
        casesForReview: casesForReview.length,
        autoLinked: autoLinkedCount,
        rejectedPairs,
      },
    });

  } catch (err) {
    console.error(`[Pipeline] Fatal error for batch ${batchId}:`, err.message, err.stack);

    await ImportBatch.findByIdAndUpdate(batchId, {
      $set: {
        status: 'failed',
        processingStage: 'failed',
        errorMessage: err.message,
        completedAt: new Date(),
      },
    }).catch((e) => console.error('[Pipeline] Failed to update batch status:', e.message));

    await logAudit({
      actor: actorId,
      actorName,
      action: 'PIPELINE_FAILED',
      affectedBatch: batchId,
      metadata: { error: err.message },
    }).catch(() => {}); // audit failure must not mask original error

  } finally {
    // Always delete the uploaded temp file
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (cleanupErr) {
      console.error(`[Pipeline] Failed to delete temp file ${filePath}:`, cleanupErr.message);
    }
  }
}
