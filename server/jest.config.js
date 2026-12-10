
/**
 * Jest configuration for ClearMatch backend tests.
 * Uses native ES modules.
 * Tests should use mongodb-memory-server for database isolation.
 */

export default {
  testEnvironment: 'node',

  // Discover tests inside __tests__ folders.
  testMatch: ['**/__tests__/**/*.test.js'],

  // Use native ESM without Babel transformations.
  transform: {},

  // Allow enough time for MongoDB memory server startup.
  testTimeout: 60000,

  // Clear mocks between tests.
  clearMocks: true,

  // Show individual test results.
  verbose: true,

  // Prevent Jest from silently passing when tests are missing.
  passWithNoTests: false
};
