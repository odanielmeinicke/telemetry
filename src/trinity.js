/**
 * Telemetry Trinity: combines Span, LogCtx, and Stack into an atomic scoped context.
 * Enables scoped instrumentation across critical functions.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { Span } from './span.js'
import { LogCtx } from './logctx.js'
import { Stack } from './stack.js'
import { SpanType } from './constants.js'

// Object

export class Trinity {

  // Lifecycle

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
   * @param {Object} attributes - Contextual attributes
   * @param {Function} callback - Async or sync callback
   * @param {string} [type=SpanType.TASK] - SpanType
   * @returns {Promise<*>}
   */
  static async trace(name, attributes, callback, type = SpanType.TASK) {
    let attrs = attributes
    let fn = callback
    let spanType = type
    if (typeof attributes === 'function') {
      spanType = typeof callback === 'string' ? callback : SpanType.TASK
      fn = attributes
      attrs = {}
    }

    const span = Span.start(name, spanType)
    if (attrs && typeof attrs === 'object') {
      for (const [k, v] of Object.entries(attrs)) {
        span.setAttribute(k, v)
      }
    }

    const logCtxBuilder = LogCtx.builder().putAll(attrs || {})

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
