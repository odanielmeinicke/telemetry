/**
 * Telemetry Trinity: combines Span, LogCtx, and Stack into an atomic scoped context.
 * Enables scoped instrumentation across critical functions.
 *
 * @see ../docs/01-architecture-and-trinity.md
 */

import { Span } from './span.js'
import { LogCtx } from './logctx.js'
import { Stack } from './stack.js'
import { SpanType } from './constants.js'

// Object

export class Trinity {

  // Object

  /**
   * @param {Span.Inner} span
   * @param {string} name
   */
  constructor(span, name) {
    this.span = span
    this.name = name
  }

  // Public Methods

  /**
   * Executes a callback within a combined Span, LogCtx, and Stack context.
   *
   * @param {string} name - Operation identifier
   * @param {Object} [attributes={}] - Contextual attributes to attach to the span and log context
   * @param {Function} callback - Async or sync callback
   * @param {string} [type=SpanType.TASK] - SpanType
   * @returns {Promise<*>}
   * @throws {TypeError} If attributes is provided but is not a plain object,
   *   or if callback is not a function, or if name is not a non-empty string.
   */
  static async trace(name, attributes, callback, type = SpanType.TASK) {
    // Verifications
    if (typeof name !== 'string' || name === '') {
      throw new TypeError('name must be a non-empty string')
    }

    let attrs = attributes
    let fn = callback
    let spanType = type

    // Handle case where callback is passed as the second argument:
    // trace(name, callback) - attributes is actually the callback
    if (typeof attributes === 'function') {
      spanType = typeof callback === 'string' ? callback : SpanType.TASK
      fn = attributes
      attrs = undefined
    }

    if (typeof fn !== 'function') {
      throw new TypeError('callback must be a function')
    }

    const span = Span.start(name, spanType)

    // Set span attributes if provided - fail fast if not a plain object
    if (attrs !== undefined && attrs !== null) {
      if (typeof attrs !== 'object' || attrs === null || Array.isArray(attrs)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      for (const [k, v] of Object.entries(attrs)) {
        span.setAttribute(k, v)
      }
    }

    // Build log context: only merge attributes if they were explicitly provided.
    // When attrs is absent, use an empty builder without defaulting to {} silently.
    const logCtxBuilder = attrs !== undefined && attrs !== null
      ? LogCtx.builder().putAll(attrs)
      : LogCtx.builder()

    return logCtxBuilder.run(() => {
      return Stack.runWith(name, async () => {
        try {
          const result = await fn(span)
          return result
        } catch (error) {
          span.recordException(error)
          throw error
        } finally {
          span.end()
        }
      })
    })
  }

}