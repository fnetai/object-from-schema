/**
 * A cache for schema elements to improve performance.
 * Caches resolved references, validation results, and processed schemas.
 */
class SchemaCache {
  constructor() {
    this.reset();
  }

  /**
   * Resets the cache.
   */
  reset() {
    this.refs = new Map();
    this.validations = new Map();
    this.processedSchemas = new Map();
  }

  /**
   * Gets a cached reference.
   * 
   * @param {string} ref - The reference to get.
   * @returns {Object|undefined} The cached reference or undefined if not found.
   */
  getRef(ref) {
    return this.refs.get(ref);
  }

  /**
   * Sets a cached reference.
   * 
   * @param {string} ref - The reference to set.
   * @param {Object} schema - The schema to cache.
   */
  setRef(ref, schema) {
    this.refs.set(ref, schema);
  }

  /**
   * Gets a cached validation result.
   * 
   * @param {string} key - The validation key.
   * @returns {boolean|string|undefined} The cached validation result or undefined if not found.
   */
  getValidation(key) {
    return this.validations.get(key);
  }

  /**
   * Sets a cached validation result.
   * 
   * @param {string} key - The validation key.
   * @param {boolean|string} result - The validation result to cache.
   */
  setValidation(key, result) {
    this.validations.set(key, result);
  }

  /**
   * Gets a cached processed schema.
   * 
   * @param {string} key - The schema key.
   * @returns {Object|undefined} The cached processed schema or undefined if not found.
   */
  getProcessedSchema(key) {
    return this.processedSchemas.get(key);
  }

  /**
   * Sets a cached processed schema.
   * 
   * @param {string} key - The schema key.
   * @param {Object} schema - The processed schema to cache.
   */
  setProcessedSchema(key, schema) {
    this.processedSchemas.set(key, schema);
  }

  /**
   * Creates a validation key from a value and constraints.
   * 
   * @param {any} value - The value being validated.
   * @param {Object} constraints - The constraints being validated against.
   * @returns {string} The validation key.
   */
  createValidationKey(value, constraints) {
    return `${JSON.stringify(value)}_${JSON.stringify(constraints)}`;
  }

  /**
   * Creates a schema key from a schema object.
   * 
   * @param {Object} schema - The schema object.
   * @returns {string} The schema key.
   */
  createSchemaKey(schema) {
    return JSON.stringify(schema);
  }
}

// Export a singleton instance
export default new SchemaCache();
