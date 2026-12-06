/**
 * Log context management backed by AsyncLocalStorage.
 * Attaches key-value pairs to the current asynchronous boundary so every log entry emitted inside
 * it carries the same correlation attributes. Uses only the run-based API, so it works on every
 * runtime that provides node:async_hooks (Node.js and Cloudflare Workers alike).
 *
 * @see ../docs/02-logging-and-context.md
 * @see ../../../patterns/backend/javascript/async-context.md
 */

import { AsyncLocalStorage } from 'node:async_hooks'

// Static

export const logCtxStore = new AsyncLocalStorage()

/**
 * Returns a builder for constructing log contexts.
 *
 * @returns {LogCtx.Builder} A new builder instance
 */
export function builder() {
  return new LogCtx.Builder()
}

// Object

export class LogCtx {

  // Object
  /**
   * Creates a log context holding the given correlation pairs.
   *
   * @param {Object} [pairs={}] - Key-value pairs for the context
   * @throws {TypeError} If pairs is not a plain object
   */
  constructor(pairs = {}) {
    // Verifications
    if (typeof pairs !== 'object' || pairs === null || Array.isArray(pairs)) {
      throw new TypeError('pairs must be a plain object')
    }
    this.pairs = { ...pairs }
  }

  // Static
  /**
   * Returns a builder for constructing log contexts incrementally.
   *
   * @returns {LogCtx.Builder} A new builder instance
   */
  static builder() {
    return new LogCtx.Builder()
  }

  /**
   * Returns the log context of the current asynchronous boundary, or an empty context when none
   * is installed.
   *
   * @returns {LogCtx} The current log context
   */
  static current() {
    const context = logCtxStore.getStore()
    if (context === undefined) {
      return new LogCtx()
    }
    return context
  }

  /**
   * Runs a callback inside a context that merges the ambient pairs with the given ones.
   *
   * @param {Object} pairs - Context key-value pairs
   * @param {Function} callback - Function executed within the merged context
   * @returns {*} Return value of the callback
   * @throws {TypeError} If pairs is not a plain object or callback is not a function
   */
  static runWith(pairs, callback) {
    // Verifications
    if (typeof pairs !== 'object' || pairs === null || Array.isArray(pairs)) {
      throw new TypeError('pairs must be a plain object')
    }
    if (typeof callback !== 'function') {
      throw new TypeError('callback must be a function')
    }

    const context = new LogCtx({ ...LogCtx.current().pairs, ...pairs })
    return logCtxStore.run(context, callback)
  }

  // Public Methods
  /**
   * Serializes the context to a plain object for JSON logging.
   *
   * @returns {Object} Shallow copy of the context pairs
   */
  toJSON() {
    return { ...this.pairs }
  }

}

/**
 * Builder for constructing log contexts incrementally.
 * Accessed as LogCtx.Builder (Java-style nested class).
 */
LogCtx.Builder = class Builder {

  // Object
  constructor() {
    this.pairs = {}
  }

  // Public Methods
  /**
   * Adds a key-value pair to the context being built.
   *
   * @param {string} key - The context key
   * @param {*} value - The context value
   * @returns {LogCtx.Builder} This builder for chaining
   * @throws {TypeError} If key is not a non-empty string
   */
  put(key, value) {
    // Verifications
    if (typeof key !== 'string' || key === '') {
      throw new TypeError('key must be a non-empty string')
    }
    this.pairs[key] = value
    return this
  }

  /**
   * Adds every key-value pair of the given object to the context being built.
   *
   * @param {Object} pairs - Key-value pairs to merge
   * @returns {LogCtx.Builder} This builder for chaining
   * @throws {TypeError} If pairs is not a plain object
   */
  putAll(pairs) {
    // Verifications
    if (typeof pairs !== 'object' || pairs === null || Array.isArray(pairs)) {
      throw new TypeError('pairs must be a plain object')
    }

    Object.assign(this.pairs, pairs)
    return this
  }

  /**
   * Runs a callback inside the context accumulated by this builder.
   *
   * @param {Function} callback - Callback function
   * @returns {*} Result of the callback
   * @throws {TypeError} If callback is not a function
   */
  run(callback) {
    if (typeof callback !== 'function') {
      throw new TypeError('callback must be a function')
    }
    return LogCtx.runWith(this.pairs, callback)
  }

}