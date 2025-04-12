/**
 * A utility for handling errors in a consistent way.
 * Provides better error messages and validation feedback.
 */

/**
 * Formats an error message for display.
 * 
 * @param {Error|string} error - The error to format.
 * @param {Object} options - Additional options.
 * @param {string} [options.context] - The context in which the error occurred.
 * @param {string} [options.path] - The path in the schema where the error occurred.
 * @returns {string} The formatted error message.
 */
export function formatError(error, { context = '', path = '' } = {}) {
  const errorMessage = error instanceof Error ? error.message : error;
  const contextPrefix = context ? `[${context}] ` : '';
  const pathPrefix = path ? `at ${path}: ` : '';
  
  return `${contextPrefix}${pathPrefix}${errorMessage}`;
}

/**
 * Handles a schema validation error.
 * 
 * @param {string} message - The error message.
 * @param {Object} options - Additional options.
 * @param {string} [options.path] - The path in the schema where the error occurred.
 * @param {string} [options.value] - The value that caused the error.
 * @param {string} [options.constraint] - The constraint that was violated.
 * @returns {string} The formatted error message.
 */
export function handleValidationError(message, { path = '', value = '', constraint = '' } = {}) {
  let formattedMessage = message;
  
  if (path) {
    formattedMessage = `${path}: ${formattedMessage}`;
  }
  
  if (value !== '') {
    formattedMessage += ` (received: ${JSON.stringify(value)})`;
  }
  
  if (constraint) {
    formattedMessage += ` (constraint: ${constraint})`;
  }
  
  return formattedMessage;
}

/**
 * Handles a reference resolution error.
 * 
 * @param {Error|string} error - The error to handle.
 * @param {string} ref - The reference that caused the error.
 * @returns {string} The formatted error message.
 */
export function handleRefError(error, ref) {
  const errorMessage = error instanceof Error ? error.message : error;
  return `Failed to resolve reference "${ref}": ${errorMessage}`;
}

/**
 * Handles a schema parsing error.
 * 
 * @param {Error|string} error - The error to handle.
 * @param {string} source - The source of the schema.
 * @returns {string} The formatted error message.
 */
export function handleSchemaError(error, source) {
  const errorMessage = error instanceof Error ? error.message : error;
  return `Failed to parse schema from "${source}": ${errorMessage}`;
}

/**
 * Handles a circular reference error.
 * 
 * @param {string} ref - The reference that caused the circular dependency.
 * @param {Array<string>} chain - The chain of references that led to the circular dependency.
 * @returns {string} The formatted error message.
 */
export function handleCircularError(ref, chain = []) {
  const chainStr = chain.length > 0 ? ` (${chain.join(' -> ')})` : '';
  return `Circular reference detected: "${ref}"${chainStr}`;
}
