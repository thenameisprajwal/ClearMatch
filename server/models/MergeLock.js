import mongoose from 'mongoose';

/**
 * MergeLock — tiny cross-process mutex stored in MongoDB.
 * Serialises every operation that changes identity-group membership or cannot-link
 * constraints, so validation and write always see the same world (works on standalone
 * mongod too, where transactions are unavailable).
 */
const mergeLockSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    token: { type: String, default: null },
    holder: { type: String, default: null },
    expiresAt: { type: Date, default: () => new Date(0) }
  },
  { timestamps: true }
);

const MergeLock = mongoose.model('MergeLock', mergeLockSchema);
export default MergeLock;
