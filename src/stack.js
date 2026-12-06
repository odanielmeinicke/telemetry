/**
 * Call stack tracking using AsyncLocalStorage with edge fallback.
 * Maintains a stack of named scopes for correlating log entries with their execution context.
 * Each scope has a unique ID and timestamp for precise timing analysis.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { AsyncLocalStorage } from 'node:async_hooks'

// Static

export const stackStore = new AsyncLocalStorage()

let stackIdCounter = 0

/**
 * Pushes a new scope onto the call stack.
 * Increments the global counter for unique scope identification.
 *
 * @param {string} name - Descriptive name for this scope (e.g., "router.route.execute")
 * @returns {Stack.Scope} A scope that can be popped to restore the previous stack
 */
export function pushScope(name) {
  // Verifications
  if (!name || typeof name !== 'string') {
    throw new TypeError('scope name must be a non-empty string')
  }
  const id = ++stackIdCounter
  const entry = { id, name, timestamp: Date.now() }
  const current = Stack.current()
  const next = current.length === 0 ? [entry] : [...current, entry]
  if (typeof stackStore.enterWith === 'function') {
    stackStore.enterWith(next)
  }

  return new Stack.Scope([...current])
}

// Object

export class Stack {

  // Static
  /**
   * Pushes a new scope onto the call stack.
   *
   * @param {string} name - Scope name
   * @returns {Stack.Scope} Scope frame
   */
  static pushScope(name) {
    return pushScope(name)
  }

  /**
   * Alias for pushScope to align with documented trinity patterns.
   *
   * @param {string} name - Scope name
   * @returns {Stack.Scope} Scope frame
   */
  static push(name) {
    return pushScope(name)
  }

  /**
   * Creates and pushes a new scope frame, alias for push().
   *
   * @param {string} name - Scope name
   * @returns {Stack.Scope} Scope frame
   */
  static create(name) {
    return pushScope(name)
  }

  /**
   * Alias for runWith, aligning with documented trinity patterns.
   *
   * @param {string} name - Scope name
   * @param {Function} callback - Function to run
   * @returns {*} Result of the callback
   */
  static run(name, callback) {
    return Stack.runWith(name, callback)
  }

  /**
   * Runs an asynchronous callback with a named frame pushed to the call stack.
   *
   * @param {string} name - Scope name
   * @param {Function} callback - Function to run
   * @returns {*} Result of the callback
   */
  static runWith(name, callback) {
    // Verifications
    if (!name || typeof name !== 'string') {
      throw new TypeError('scope name must be a non-empty string')
    }
    const id = ++stackIdCounter
    const entry = { id, name, timestamp: Date.now() }
    const current = Stack.current()
    const next = current.length === 0 ? [entry] : [...current, entry]

    if (typeof stackStore.run === 'function') {
      return stackStore.run(next, callback)
    }

    return callback()
  }

  /**
   * Returns the current call stack as an array of scope entries.
   * Each entry contains id, name, and timestamp.
   *
   * @returns {Array<{id: number, name: string, timestamp: number}>} Current stack frames
   */
  static current() {
    const store = typeof stackStore.getStore === 'function' ? stackStore.getStore() : null
    if (Array.isArray(store)) {
      return [...store]
    }
    return []
  }

  static resetCounter() {
    stackIdCounter = 0
  }

}

/**
 * Scope representing a frame on the call stack.
 * Call pop() to restore the previous stack state.
 * Accessed as Stack.Scope (Java-style nested class).
 */
Stack.Scope = class Scope {

  // Object
  /**
   * Creates a scope for the previous stack state.
   *
   * @param {Array} previous - The stack state before the current scope was pushed
   */
  constructor(previous) {
    this.previous = previous
  }

  // Public Methods
  /**
   * Pops the current scope by restoring the previous stack state.
   */
  pop() {
    if (typeof stackStore.enterWith === 'function') {
      stackStore.enterWith(this.previous)
    }
  }

  dispose() {
    this.pop()
  }

  [Symbol.dispose || Symbol.for('dispose')]() {
    this.pop()
  }

}
