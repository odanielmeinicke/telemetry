/**
 * Call stack tracking backed by AsyncLocalStorage.
 * Keeps a stack of named frames for correlating log entries with their execution path. Uses only
 * the run-based API, so it works on every runtime that provides node:async_hooks (Node.js and
 * Cloudflare Workers alike).
 *
 * @see ../docs/02-logging-and-context.md
 * @see ../../../patterns/backend/javascript/async-context.md
 */

import { AsyncLocalStorage } from 'node:async_hooks'

// Static

export const stackStore = new AsyncLocalStorage()

let stackIdCounter = 0

// Object

export class Stack {

  // Static
  /**
   * Runs a callback with a frame pushed on top of the ambient stack.
   *
   * @param {string} name - Descriptive name for this frame (e.g., "IngressProxy.handle")
   * @param {Function} callback - Function executed with the frame pushed
   * @returns {*} Result of the callback
   * @throws {TypeError} If name is not a non-empty string or callback is not a function
   */
  static run(name, callback) {
    return Stack.runWith(name, callback)
  }

  /**
   * Runs a callback with a frame pushed on top of the ambient stack.
   *
   * @param {string} name - Descriptive name for this frame (e.g., "IngressProxy.handle")
   * @param {Function} callback - Function executed with the frame pushed
   * @returns {*} Result of the callback
   * @throws {TypeError} If name is not a non-empty string or callback is not a function
   */
  static runWith(name, callback) {
    // Verifications
    if (typeof name !== 'string' || name === '') {
      throw new TypeError('scope name must be a non-empty string')
    }
    if (typeof callback !== 'function') {
      throw new TypeError('callback must be a function')
    }

    return stackStore.run([...Stack.current(), createFrame(name)], callback)
  }

  /**
   * Returns the call stack of the current asynchronous boundary.
   *
   * @returns {Array<{id: number, name: string, timestamp: number}>} Current stack frames, outermost first
   */
  static current() {
    const frames = stackStore.getStore()
    if (frames === undefined) {
      return []
    }
    return [...frames]
  }

  /**
   * Restarts frame numbering, so a process can begin its first frame at 1.
   */
  static resetCounter() {
    stackIdCounter = 0
  }

}

// Utilities

/**
 * Creates the frame that starts now.
 *
 * @param {string} name - Frame name
 * @returns {{id: number, name: string, timestamp: number}} Frame entry
 */
function createFrame(name) {
  return { id: ++stackIdCounter, name, timestamp: Date.now() }
}