/**
 * Log context management using AsyncLocalStorage with edge fallback.
 * Provides structured contextual logging by attaching key-value pairs to the current async context.
 * Each log entry automatically includes the active context for correlation.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { AsyncLocalStorage } from 'node:async_hooks'

// Static

export const logCtxStore = new AsyncLocalStorage()
export const logCtxDefault = Object.freeze({})

/**
 * Returns a new builder for constructing log contexts.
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
   * Creates a new log context with the given key-value pairs.
   *
   * @param {Object} pairs - Key-value pairs for the context
   */
  constructor(pairs) {
    this.pairs = pairs || {}
  }

  // Static
  /**
   * Returns a new builder for constructing log contexts incrementally.
   *
   * @returns {LogCtx.Builder} A new builder instance
   */
  static builder() {
    return new LogCtx.Builder()
  }

  /**
   * Creates, installs, and returns a scoped log context initialized with a key-value pair.
   *
   * @param {string} [key] - Initial key
   * @param {*} [value] - Initial value
   * @returns {LogCtx.Scope} Installed log context scope supporting .put(k, v) chaining
   */
  static create(key, value) {
    const b = new LogCtx.Builder()
    if (key !== undefined) {
      b.put(key, value)
    }
    return b.install()
  }

  /**
   * Returns the current log context from the async local storage.
   * If no context is set, returns the default frozen empty object.
   *
   * @returns {LogCtx} The current log context
   */
  static current() {
    const store = typeof logCtxStore.getStore === 'function' ? logCtxStore.getStore() : null
    if (store && typeof store === 'object') {
      return store
    }
    return logCtxDefault
  }

  /**
   * Runs an asynchronous callback within a scoped log context.
   * Merges provided pairs with any ambient parent context.
   *
   * @param {Object} pairs - Context key-value pairs
   * @param {Function} callback - Function or Promise to execute within this context
   * @returns {*} Return value of the callback
   */
  static runWith(pairs, callback) {
    const current = LogCtx.current()
    const previousPairs = (current && current.pairs) ? { ...current.pairs } : {}
    const merged = { ...previousPairs, ...(pairs || {}) }
    const ctx = new LogCtx(merged)

    if (typeof logCtxStore.run === 'function') {
      return logCtxStore.run(ctx, callback)
    }

    return callback()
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
 * Usage: LogCtx.builder().put('key', value).install()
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
   * Keys are coerced to strings.
   *
   * @param {string|number|symbol} key - The context key
   * @param {*} value - The context value
   * @returns {LogCtx.Builder} This builder for chaining
   */
  put(key, value) {
    this.pairs[String(key)] = value
    return this
  }

  /**
   * Adds all key-value pairs from an object to the context being built.
   *
   * @param {Object} [obj] - Object containing key-value pairs
   * @returns {LogCtx.Builder} This builder for chaining
   */
  putAll(obj) {
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        this.pairs[String(k)] = v
      }
    }
    return this
  }

  /**
   * Installs the built context into the async local storage.
   * Merges with any existing context, with new values taking precedence.
   *
   * @returns {LogCtx.Scope} A scope that can be uninstalled to restore previous context
   */
  install() {
    const current = LogCtx.current()
    const previousPairs = (current && current.pairs) ? { ...current.pairs } : {}
    const merged = { ...previousPairs, ...this.pairs }
    const ctx = new LogCtx(merged)

    if (typeof logCtxStore.enterWith === 'function') {
      logCtxStore.enterWith(ctx)
    }
    return new LogCtx.Scope(previousPairs)
  }

  /**
   * Runs an asynchronous callback within the context accumulated by this builder.
   *
   * @param {Function} callback - Callback function
   * @returns {*} Result of the callback
   */
  run(callback) {
    return LogCtx.runWith(this.pairs, callback)
  }

}

/**
 * Scope representing an installed log context.
 * Call uninstall() to restore the previous context.
 * Accessed as LogCtx.Scope (Java-style nested class).
 */
LogCtx.Scope = class Scope {

  // Object
  constructor(previousPairs) {
    this.previousPairs = previousPairs
  }

  // Public Methods
  /**
   * Adds or updates a key-value pair in the active log context.
   *
   * @param {string|number} k - Key
   * @param {*} v - Value
   * @returns {LogCtx.Scope} This scope for chaining
   */
  put(k, v) {
    const current = LogCtx.current()
    const pairs = (current && current.pairs) ? { ...current.pairs } : {}
    pairs[String(k)] = v
    const ctx = new LogCtx(pairs)
    if (typeof logCtxStore.enterWith === 'function') {
      logCtxStore.enterWith(ctx)
    }
    return this
  }

  /**
   * Restores the previous context by re-entering the async local storage with it.
   */
  uninstall() {
    const ctx = new LogCtx(this.previousPairs)
    if (typeof logCtxStore.enterWith === 'function') {
      logCtxStore.enterWith(ctx)
    }
  }

  dispose() {
    this.uninstall()
  }

  [Symbol.dispose || Symbol.for('dispose')]() {
    this.uninstall()
  }

}
