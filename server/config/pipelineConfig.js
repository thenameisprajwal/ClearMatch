
/**
 * ClearMatch pipeline configuration.
 *
 * Contains tunable parameters for:
 * - Field comparison weights
 * - Auto-link and review thresholds
 * - Date parsing
 * - Candidate blocking
 *
 * Configuration updates support deep merging so updating one
 * property does not erase other existing properties.
 */

export const defaultConfig = {
  weights: {
    ucic: 0.30,
    dob: 0.20,
    name: 0.20,
    phone: 0.15,
    address: 0.10,
    email: 0.05
  },

  thresholds: {
    autoLink: 0.90,
    reviewRequired: 0.65
  },

  dateFormat: process.env.PIPELINE_DATE_FORMAT || 'DD/MM/YYYY',

  blocking: {
    usePhone: true,
    useEmail: true,
    useDobPhonetic: true,
    useNamePrefixDob: true,
    useUcic: true
  }
};

const cloneConfig = (config) => ({
  weights: { ...config.weights },
  thresholds: { ...config.thresholds },
  dateFormat: config.dateFormat,
  blocking: { ...config.blocking }
});

const mergeConfig = (current, updates) => ({
  ...current,

  ...updates,

  weights: {
    ...current.weights,
    ...(updates.weights || {})
  },

  thresholds: {
    ...current.thresholds,
    ...(updates.thresholds || {})
  },

  blocking: {
    ...current.blocking,
    ...(updates.blocking || {})
  }
});

const validateConfig = (config) => {
  // Validate weights.
  const weightValues = Object.values(config.weights);

  for (const weight of weightValues) {
    if (
      typeof weight !== 'number' ||
      !Number.isFinite(weight) ||
      weight < 0 ||
      weight > 1
    ) {
      throw new Error(
        'Invalid pipeline weight. Every weight must be a number between 0 and 1.'
      );
    }
  }

  const totalWeight = weightValues.reduce(
    (total, weight) => total + weight,
    0
  );

  if (Math.abs(totalWeight - 1) > 0.001) {
    throw new Error(
      `Pipeline weights must add up to 1. Current total: ${totalWeight}`
    );
  }

  // Validate thresholds.
  const { autoLink, reviewRequired } = config.thresholds;

  if (
    typeof autoLink !== 'number' ||
    !Number.isFinite(autoLink) ||
    autoLink < 0 ||
    autoLink > 1
  ) {
    throw new Error('autoLink threshold must be between 0 and 1.');
  }

  if (
    typeof reviewRequired !== 'number' ||
    !Number.isFinite(reviewRequired) ||
    reviewRequired < 0 ||
    reviewRequired > 1
  ) {
    throw new Error('reviewRequired threshold must be between 0 and 1.');
  }

  if (autoLink <= reviewRequired) {
    throw new Error(
      'autoLink threshold must be greater than reviewRequired threshold.'
    );
  }

  // Validate date format.
  const supportedDateFormats = ['DD/MM/YYYY', 'MM/DD/YYYY'];

  if (!supportedDateFormats.includes(config.dateFormat)) {
    throw new Error(
      'Unsupported date format. Use DD/MM/YYYY or MM/DD/YYYY.'
    );
  }

  // Validate blocking settings.
  for (const value of Object.values(config.blocking)) {
    if (typeof value !== 'boolean') {
      throw new Error(
        'Every blocking configuration option must be a boolean.'
      );
    }
  }

  return true;
};

// Runtime configuration.
let activeConfig = cloneConfig(defaultConfig);

/**
 * Returns a copy of the active configuration.
 * External code cannot accidentally mutate the runtime configuration.
 */
export const getConfig = () => cloneConfig(activeConfig);

/**
 * Updates configuration using deep merging.
 *
 * Example:
 * setConfig({
 *   thresholds: {
 *     autoLink: 0.95
 *   }
 * });
 *
 * Existing reviewRequired and other settings remain unchanged.
 */
export const setConfig = (newConfig) => {
  if (
    !newConfig ||
    typeof newConfig !== 'object' ||
    Array.isArray(newConfig)
  ) {
    throw new Error('Pipeline configuration must be an object.');
  }

  const allowedKeys = [
    'weights',
    'thresholds',
    'dateFormat',
    'blocking'
  ];

  for (const key of Object.keys(newConfig)) {
    if (!allowedKeys.includes(key)) {
      throw new Error(`Unknown pipeline configuration option: ${key}`);
    }
  }

  const nextConfig = mergeConfig(activeConfig, newConfig);

  validateConfig(nextConfig);

  activeConfig = cloneConfig(nextConfig);

  return getConfig();
};

/**
 * Resets runtime configuration to defaults.
 * Useful for isolated tests and administrative resets.
 */
export const resetConfig = () => {
  activeConfig = cloneConfig(defaultConfig);

  return getConfig();
};
