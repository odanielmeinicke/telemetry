/**
 * Distributed tracing span management.
 * Wraps OpenTelemetry spans with the library conventions for naming, types, and logging.
 * Integrates with LogCtx and Stack for the instrumentation trinity pattern.
 * Spans are created through static start() and must be ended explicitly.
 *
 * @see ../docs/01-architecture-and-trinity.md
 */

import { LogCtx } from './logctx.js'
import { SpanType, INSTRUMENTATION_SCOPE_NAME } from './constants.js'

// Static

let tracerProvider = null
let globalLogger = null
let meterProvider = null

/**
 * Returns the current global tracer provider.
 *
 * @returns {Object|null} The tracer provider or null if not set
 */
export function getTracerProvider() {
  return tracerProvider
}

/**
 * Sets the global OpenTelemetry tracer provider.
 * Called by init() after SDK initialization.
 *
 * @param {Object} provider - The OpenTelemetry tracer provider
 */
export function setTracerProvider(provider) {
  tracerProvider = provider
}

export const installTracer = setTracerProvider

/**
 * Returns the global meter provider.
 *
 * @returns {Object|null} The meter provider or null if not set
 */
export function getMeterProvider() {
  return meterProvider
}

/**
 * Sets the global meter provider.
 * Called by init() after SDK initialization.
 *
 * @param {Object} provider - The OpenTelemetry meter provider
 */
export function setMeterProvider(provider) {
  meterProvider = provider
}

/**
 * Returns the global logger instance.
 *
 * @returns {Object|null} The global logger or null if not set
 */
export function getGlobalLogger() {
  return globalLogger
}

/**
 * Sets the global logger instance for span operations.
 * Called by init() after logger creation.
 *
 * @param {Object} logger - The global logger instance
 */
export function setGlobalLogger(logger) {
  globalLogger = logger
}

// Object

export class Span {

  // Static
  static Type = SpanType

  /**
   * Starts a new span with the given name and type.
   * Validates parameters and delegates to Span.Inner for actual creation.
   *
   * @param {string} name - Span name in snake_case with dots (e.g., 'router.route.execute')
   * @param {string} type - Span type: SERVER, CLIENT, INTERNAL, PRODUCER, CONSUMER, or TASK
   * @returns {Span.Inner} The started span
   * @throws {TypeError} If name is not a non-empty string or type is invalid
   */
  static start(name, type) {
    // Verifications
    if (!name || typeof name !== 'string') {
      throw new TypeError('span name must be a non-empty string')
    } else if (!Object.values(SpanType).includes(type)) {
      throw new TypeError('span type must be a valid SpanType value')
    }

    return Span.Inner.start(name, type)
  }

  /**
   * Creates and starts a new span, alias for start().
   *
   * @param {string} name - Span name
   * @param {string} type - Span type
   * @returns {Span.Inner} The started span
   */
  static create(name, type) {
    return Span.start(name, type)
  }

  /**
   * Records an exception on a temporary error span.
   * Creates a dedicated error span with the exception details and logs via the global logger.
   * Used for capturing errors that occur outside an active span.
   *
   * @param {Error} error - The error to record
   */
  static recordException(error) {
    if (!(error instanceof Error)) {
      throw new TypeError('error must be an Error instance')
    }

    if (tracerProvider && typeof tracerProvider.getTracer === 'function') {
        const current = LogCtx.current()
        const context = (current && current.pairs) ? current.pairs : {}
        const span = tracerProvider.getTracer(INSTRUMENTATION_SCOPE_NAME).startSpan('error', {
          attributes: { 'error.message': error.message, 'error.stack': error.stack, ...context }
        })

        span.recordException(error)
        span.end()
      }

      const log = getGlobalLogger()
      if (log && typeof log.severe === 'function') {
        log.severe().cause(error).log('span recorded an exception while running: ' + error.message)
      }
    }
  }

/**
 * Internal span wrapper holding the OpenTelemetry span.
 * Accessed as Span.Inner (Java-style nested class).
 */
Span.Inner = class Inner {

  // Object
  constructor(otelSpan, name, type) {
    this.otelSpan = otelSpan
    this.name = name
    this.type = type
    this.startedAt = Date.now()
    this.ended = false
  }

  // Static
  static start(name, type) {
    if (!tracerProvider || typeof tracerProvider.getTracer !== 'function') {
      return new Span.Inner(null, name, type)
    }
    const tracer = tracerProvider.getTracer(INSTRUMENTATION_SCOPE_NAME)
    const otelSpan = tracer.startSpan(name, { attributes: { 'span.type': type } })
    const inner = new Span.Inner(otelSpan, name, type)
    otelSpan.addEvent('span.start', { 'span.type': type })

    const log = getGlobalLogger()
    if (log && typeof log.trace === 'function') {
      log.trace('span started: ' + name + ' type=' + type)
    }

    return inner
  }

  // Public Methods

  /**
   * Ends the span if not already ended.
   * Logs the end event via the global logger.
   */
  end() {
    if (this.ended) return

    this.ended = true
    if (this.otelSpan && typeof this.otelSpan.end === 'function') {
      this.otelSpan.end()
    }
    const log = getGlobalLogger()

    if (log && typeof log.trace === 'function') {
      log.trace('span ended: ' + this.name + ' after ' + (Date.now() - this.startedAt) + ' ms')
    }
  }

  /**
   * Sets a single attribute on this span.
   *
   * @param {string} key - Attribute key
   * @param {*} value - Attribute value
   */
  setAttribute(key, value) {
    this.setAttributes({ [key]: value })
  }

  /**
   * Sets custom attributes on this span.
   *
   * @param {Object} attributes - Key-value attributes to record
   */
  setAttributes(attributes) {
    if (attributes === undefined || attributes === null) {
      return this
    }
    if (typeof attributes !== 'object' || Array.isArray(attributes)) {
      throw new TypeError('attributes must be a plain object if provided')
    }
    if (this.otelSpan && typeof this.otelSpan.setAttributes === 'function') {
      this.otelSpan.setAttributes(attributes)
    }
    return this
  }

  /**
   * Records an exception on this span and sets error status.
   *
   * @param {Error} error - The error to record
   */
  recordException(error) {
    if (!(error instanceof Error)) {
      throw new TypeError('error must be an Error instance')
    }

    if (this.otelSpan) {
      if (typeof this.otelSpan.recordException === 'function') {
        this.otelSpan.recordException(error)
      }
      if (typeof this.otelSpan.setAttributes === 'function') {
        this.otelSpan.setAttributes({
          'error.message': error.message,
          'error.stack': error.stack
        })
      }
      if (typeof this.otelSpan.setStatus === 'function') {
        this.otelSpan.setStatus({ code: 2, message: error.message })
      }
    }
  }

  dispose() {
    this.end()
  }

  [Symbol.dispose || Symbol.for('dispose')]() {
    this.end()
  }

}
