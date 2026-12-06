/**
 * Structured JSON logger with OpenTelemetry correlation.
 * Produces JSON log entries with timestamp, level, service, message, log context, and call stack.
 * Levels follow the documented envelope: TRACE, DEBUG, INFO, WARN, ERROR, FATAL.
 * Integrates with LogCtx and Stack for automatic context injection.
 *
 * @see ../docs/01-architecture-and-trinity.md
 */

import { trace } from '@opentelemetry/api'
import { LogCtx } from './logctx.js'
import { Stack } from './stack.js'
import { isCollectorReachable, globalLogBuffer } from './buffer.js'

// Object

export class Logger {

  // Object
  /**
   * Creates a logger for the given service.
   *
   * @param {string} serviceName - Name of the service for log identification
   */
  constructor(serviceName) {
    // Verifications
    if (!serviceName || typeof serviceName !== 'string') {
      throw new TypeError('serviceName must be a non-empty string')
    }
    this.serviceName = serviceName
  }

  // Public Methods

  /**
   * Returns a builder for trace-level logging, or logs immediately if message provided.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for trace log entry
   */
  trace(message, attributes) {
    const builder = new Logger.Builder(this, 'TRACE')
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      builder.attributes(attributes)
    }
    if (typeof message === 'string') {
      builder.log(message)
    }
    return builder
  }

  /**
   * Returns a builder for debug-level logging, or logs immediately if message provided.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for debug log entry
   */
  debug(message, attributes) {
    const builder = new Logger.Builder(this, 'DEBUG')
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      builder.attributes(attributes)
    }
    if (typeof message === 'string') {
      builder.log(message)
    }
    return builder
  }

  /**
   * Returns a builder for info-level logging, or logs immediately if message provided.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for info log entry
   */
  info(message, attributes) {
    const builder = new Logger.Builder(this, 'INFO')
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      builder.attributes(attributes)
    }
    if (typeof message === 'string') {
      builder.log(message)
    }
    return builder
  }

  /**
   * Returns a builder for warn-level logging, or logs immediately if message provided.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for warn log entry
   */
  warn(message, attributes) {
    const builder = new Logger.Builder(this, 'WARN')
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      builder.attributes(attributes)
    }
    if (typeof message === 'string') {
      builder.log(message)
    }
    return builder
  }

  /**
   * Returns a builder for severe/error-level logging, or logs immediately if message provided.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for severe log entry
   */
  severe(message, attributes) {
    const builder = new Logger.Builder(this, 'ERROR')
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      builder.attributes(attributes)
    }
    if (typeof message === 'string') {
      builder.log(message)
    }
    return builder
  }

  /**
   * Alias for severe() adhering to standard error-level naming.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for error log entry
   */
  error(message, attributes) {
    return this.severe(message, attributes)
  }

  /**
   * Returns a builder for fatal-level logging, or logs immediately if message provided.
   * Fatal marks a failure that leaves the process or the request unable to continue.
   *
   * @param {string} [message] - Optional log message to emit immediately
   * @param {Object} [attributes] - Optional contextual attributes
   * @returns {Logger.Builder} Builder for fatal log entry
   */
  fatal(message, attributes) {
    const builder = new Logger.Builder(this, 'FATAL')
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      builder.attributes(attributes)
    }
    if (typeof message === 'string') {
      builder.log(message)
    }
    return builder
  }

  /**
   * Internal emit method - emits single-line JSON log with active context, stack, and trace IDs.
   *
   * @param {string} level - Log level
   * @param {string} message - Log message
   * @param {Error} [cause] - Optional error cause
   * @param {Object} [attributes] - Optional custom attributes
   */
  emit(level, message, cause, attributes) {
    const canonicalLevel = typeof level === 'string' ? level.toUpperCase() : 'INFO'
    const entry = {
      timestamp: new Date().toISOString(),
      level: canonicalLevel,
      service: this.serviceName,
      message: message,
      context: LogCtx.current(),
      stack: Stack.current()
    }

    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      if (Object.keys(attributes).length > 0) {
        entry.attributes = { ...attributes }
      }
    }

    const activeSpan = trace.getActiveSpan()
    const spanCtx = (activeSpan && typeof activeSpan.spanContext === 'function') ? activeSpan.spanContext() : null
    if (spanCtx && spanCtx.traceId) {
      entry.trace_id = spanCtx.traceId
      entry.span_id = spanCtx.spanId
    }

    if (cause instanceof Error) {
      entry.cause = { message: cause.message, stack: cause.stack }
      entry.exception = { message: cause.message, stacktrace: cause.stack }
    }

    const serialized = JSON.stringify(entry)
    console.log(serialized)

    // When collector is offline during runtime, buffer in the pre-allocated circular buffer
    if (!isCollectorReachable()) {
      globalLogBuffer.push(serialized)
    }
  }

}

/**
 * Universal fluent builder for log entries.
 * Supports all log levels with optional cause attachment.
 * Usage: logger.info().cause(error).log('operation completed for actor 42 in 18 ms')
 * Accessed as Logger.Builder (Java-style nested class).
 */
Logger.Builder = class Builder {

  // Object
  /**
   * Creates a log builder for the given logger and level.
   *
   * @param {Logger} logger - The logger instance
   * @param {string} level - Log level (TRACE, DEBUG, INFO, WARN, ERROR, FATAL)
   */
  constructor(logger, level) {
    // Verifications
    if (!logger || !(logger instanceof Logger)) {
      throw new TypeError('logger must be an instance of Logger')
    }
    if (!level || typeof level !== 'string') {
      throw new TypeError('level must be a non-empty string')
    }
    this.logger = logger
    this.level = level.toUpperCase()
    this.causeError = null
    this.customAttributes = {}
  }

  // Public Methods

  /**
   * Attaches an attribute to this log entry.
   *
   * @param {string} key - Attribute key
   * @param {*} value - Attribute value
   * @returns {Logger.Builder} This builder for chaining
   */
  attribute(key, value) {
    if (typeof key !== 'string' || key === '') {
      throw new TypeError('key must be a non-empty string')
    }
    if (value !== undefined) {
      this.customAttributes[key] = value
    }
    return this
  }

  /**
   * Attaches multiple attributes to this log entry.
   *
   * @param {Object} attributes - Object containing key-value pairs
   * @returns {Logger.Builder} This builder for chaining
   */
  attributes(attributes) {
    if (attributes !== undefined && attributes !== null) {
      if (typeof attributes !== 'object' || Array.isArray(attributes)) {
        throw new TypeError('attributes must be a plain object if provided')
      }
      for (const [k, v] of Object.entries(attributes)) {
        if (v !== undefined) {
          this.customAttributes[k] = v
        }
      }
    }
    return this
  }

  /**
   * Attaches an error as the cause of this log entry.
   * Works for all log levels.
   *
   * @param {Error} error - The error that caused or contextualizes this log
   * @returns {Logger.Builder} This builder for chaining
   */
  cause(error) {
    if (error instanceof Error) {
      this.causeError = error
    } else if (error !== undefined && error !== null) {
      throw new TypeError('error must be an Error instance')
    }
    return this
  }

  /**
   * Emits the log entry with the configured level and optional cause.
   *
   * @param {string} message - Log message
   */
  log(message) {
    this.logger.emit(this.level, message, this.causeError, this.customAttributes)
  }

}
