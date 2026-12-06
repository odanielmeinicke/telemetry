/**
 * Corporate audit buffer and batch dispatcher.
 * Maintains an in-memory bounded buffer for audit events.
 * Dispatches periodic batches via fetch.
 * Performs deterministic FIFO eviction when the memory limit is reached.
 * Flushes all pending records upon application shutdown.
 *
 * @see ../docs/04-buffer-and-audit.md
 */

import { AUDIT_BUFFER_CAPACITY_BYTES, AUDIT_FLUSH_INTERVAL, AUDIT_DISPATCH_TIMEOUT } from './constants.js'

// Static

const textEncoder = new TextEncoder()

/**
 * Validates an actor accessor object.
 *
 * @param {Object} actor - Actor accessor ({ type, name, id })
 * @param {string} label - Name of the parameter being validated, used in the error message
 * @throws {TypeError} If the actor is not an object with type, name, and id strings
 */
function assertActor(actor, label) {
  if (
    !actor || typeof actor !== 'object' ||
    !actor.type || typeof actor.type !== 'string' ||
    !actor.name || typeof actor.name !== 'string' ||
    !actor.id || typeof actor.id !== 'string'
  ) {
    throw new TypeError(label + ' must be an object with type, name, and id strings')
  }
}

/**
 * Normalizes a header map into plain string pairs.
 *
 * @param {Object|null|undefined} headers - Candidate headers
 * @returns {Object} Header pairs with string values
 * @throws {TypeError} If the headers are not a plain object
 */
function normalizeHeaders(headers) {
  if (headers === null || headers === undefined) {
    return {}
  } else if (typeof headers !== 'object' || Array.isArray(headers)) {
    throw new TypeError('headers must be an object when provided')
  }

  const normalized = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null) {
      normalized[String(key)] = String(value)
    }
  }

  return normalized
}

// Object

export class AuditBuffer {

  // Object
  /**
   * Creates a new AuditBuffer instance.
   *
   * @param {Object} [options={}] - Configuration options
   * @param {number} [options.capacity=AUDIT_BUFFER_CAPACITY_BYTES] - Maximum buffer capacity in bytes (4MB default)
   * @param {number} [options.flushInterval=AUDIT_FLUSH_INTERVAL] - Periodic flush interval in ms (60s default)
   * @param {Object|null} [options.defaultActor=null] - Fallback actor ({ type, name, id }) for events that omit one
   * @param {string|null} [options.proxyUrl=null] - Egress forward proxy URL (e.g. http://127.0.0.1:9091)
   * @param {string|null} [options.endpoint=null] - Target audit endpoint URL
   * @param {Object|null} [options.headers=null] - Extra request headers sent with every dispatch (e.g. Authorization)
   */
  constructor({
    capacity = AUDIT_BUFFER_CAPACITY_BYTES,
    flushInterval = AUDIT_FLUSH_INTERVAL,
    defaultActor = null,
    proxyUrl = null,
    endpoint = null,
    headers = null
  } = {}) {
    // Verifications
    if (typeof capacity !== 'number' || capacity <= 0) {
      throw new TypeError('capacity must be a positive number')
    } else if (typeof flushInterval !== 'number' || flushInterval <= 0) {
      throw new TypeError('flushInterval must be a positive number')
    }

    if (defaultActor !== null && defaultActor !== undefined) {
      assertActor(defaultActor, 'defaultActor')
    }

    this.capacity = capacity
    this.flushInterval = flushInterval
    this.defaultActor = defaultActor
    this.proxyUrl = proxyUrl
    this.endpoint = endpoint
    this.headers = normalizeHeaders(headers)
    this.queue = []
    this.usedBytes = 0
    this.droppedCount = 0
    this.timer = null
    this.isFlushing = false
  }

  // Public Methods

  /**
   * Initializes the audit buffer with its dispatch target and an optional default actor.
   *
   * @param {Object} options - Initialization parameters
   * @param {string} options.endpoint - Target audit endpoint URL
   * @param {Object|null} [options.defaultActor=null] - Fallback actor ({ type, name, id }) for events that omit one
   * @param {string|null} [options.proxyUrl=null] - Egress forward proxy URL
   * @param {Object|null} [options.headers] - Extra request headers sent with every dispatch
   * @param {boolean} [options.autoStartTimer=true] - Whether to start the 60s periodic timer automatically
   */
  init({ endpoint, defaultActor = null, proxyUrl = null, headers, autoStartTimer = true }) {
    // Verifications
    if (!endpoint || typeof endpoint !== 'string' || endpoint.trim() === '') {
      throw new TypeError('endpoint must be a non-empty string')
    } else if (proxyUrl !== null && proxyUrl !== undefined && (typeof proxyUrl !== 'string' || proxyUrl.trim() === '')) {
      throw new TypeError('proxyUrl must be a non-empty string when provided')
    }

    if (defaultActor !== null && defaultActor !== undefined) {
      assertActor(defaultActor, 'defaultActor')
    }

    if (defaultActor !== undefined) {
      this.defaultActor = defaultActor
    }
    if (proxyUrl !== undefined) {
      this.proxyUrl = proxyUrl
    }
    if (headers !== undefined) {
      this.headers = normalizeHeaders(headers)
    }
    this.endpoint = endpoint

    if (autoStartTimer && !this.timer) {
      this.startTimer()
    }
  }

  /**
   * Starts the periodic batch upload timer.
   * Uses unref() so the timer does not hold open the Node.js event loop.
   */
  startTimer() {
    if (this.timer) {
      clearInterval(this.timer)
    }
    this.timer = setInterval(() => {
      this.flush().catch(() => {
        // Handled internally in flush
      })
    }, this.flushInterval)
    if (this.timer && typeof this.timer.unref === 'function') {
      this.timer.unref()
    }
  }

  /**
   * Stops the periodic batch upload timer.
   */
  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  /**
   * Records a corporate audit event into the buffer.
   * If actor is not provided, attributes the event to the configured default actor.
   * Evicts oldest entries if the buffer exceeds capacity.
   *
   * @param {Object} event - Audit event record
   * @param {string} event.type - Event classification (customizable SCREAMING_SNAKE_CASE string)
   * @param {string} event.action - Operation performed
   * @param {string} event.target - Subject entity identifier
   * @param {Object} event.metadata - Contextual metadata object
   * @param {Object} [event.actor] - Invoking actor Accessor object ({ type, name, id })
   * @param {number} [event.timestamp] - Millisecond timestamp (defaults to Date.now())
   * @returns {boolean} True if recorded successfully
   * @throws {TypeError} If required fields are missing or invalid
   * @throws {Error} If event size exceeds the total buffer capacity
   */
  record(event) {
    // Verifications
    if (!event || typeof event !== 'object') {
      throw new TypeError('event must be a valid object')
    } else if (!event.type || typeof event.type !== 'string') {
      throw new TypeError('event.type must be a non-empty string')
    } else if (!event.action || typeof event.action !== 'string') {
      throw new TypeError('event.action must be a non-empty string')
    } else if (!event.target || typeof event.target !== 'string') {
      throw new TypeError('event.target must be a non-empty string')
    } else if (!event.metadata || typeof event.metadata !== 'object') {
      throw new TypeError('event.metadata must be a valid object')
    }

    let actor = event.actor
    if (actor !== undefined && actor !== null) {
      assertActor(actor, 'event.actor')
    } else if (this.defaultActor) {
      actor = this.defaultActor
    } else {
      throw new TypeError('event.actor is required when the audit buffer has no default actor configured')
    }

    const timestamp = typeof event.timestamp === 'number' && event.timestamp > 0
      ? Math.floor(event.timestamp)
      : Date.now()

    const recordEntry = {
      type: event.type,
      action: event.action,
      actor: {
        type: actor.type,
        name: actor.name,
        id: actor.id
      },
      target: event.target,
      metadata: event.metadata,
      timestamp: timestamp
    }

    const jsonStr = JSON.stringify(recordEntry)
    const entryBytes = textEncoder.encode(jsonStr).length

    if (entryBytes > this.capacity) {
      throw new Error('Audit event exceeds maximum buffer capacity')
    }

    while (this.queue.length > 0 && (this.usedBytes + entryBytes > this.capacity)) {
      const evicted = this.queue.shift()
      this.usedBytes -= evicted.bytes
      this.droppedCount++
    }

    this.queue.push({
      event: recordEntry,
      bytes: entryBytes
    })
    this.usedBytes += entryBytes

    return true
  }

  /**
   * Dispatches the buffered audit events to the target endpoint via fetch.
   *
   * @param {Object} [options={}] - Flush options
   * @param {number} [options.timeout=AUDIT_DISPATCH_TIMEOUT] - HTTP request timeout in ms
   * @param {number} [options.timeoutMs] - Alias for timeout
   * @returns {Promise<Object>} Flush result with success status and count of flushed events
   */
  async flush({ timeout = AUDIT_DISPATCH_TIMEOUT, timeoutMs } = {}) {
    const effectiveTimeout = timeoutMs !== undefined ? timeoutMs : timeout
    if (this.queue.length === 0) {
      return { success: true, flushed: 0 }
    } else if (this.isFlushing) {
      return { success: false, error: 'Flush already in progress' }
    }

    this.isFlushing = true
    const batch = this.queue.splice(0, Math.min(this.queue.length, 1024))
    const batchBytes = batch.reduce((sum, item) => sum + item.bytes, 0)
    this.usedBytes = Math.max(0, this.usedBytes - batchBytes)

    const payload = {
      events: batch.map(item => item.event)
    }
    const payloadStr = JSON.stringify(payload)
    const payloadBuffer = textEncoder.encode(payloadStr)

    try {
      await this.dispatchToEndpoint(payloadBuffer, effectiveTimeout)
      this.isFlushing = false
      return { success: true, flushed: batch.length }
    } catch (error) {
      this.queue.unshift(...batch)
      this.usedBytes += batchBytes
      this.isFlushing = false
      return { success: false, error: error.message }
    }
  }

  /**
   * Internal fetch client that sends the audit batch to the target endpoint.
   * The request sets no Content-Length, because runtimes that own the fetch implementation
   * (Cloudflare Workers, for example) forbid that header and compute it themselves.
   *
   * @param {Uint8Array} payloadBuffer - JSON encoded UTF-8 byte payload
   * @param {number} timeout - Request timeout in milliseconds
   * @returns {Promise<Object>} Response metadata
   */
  async dispatchToEndpoint(payloadBuffer, timeout) {
    const target = this.proxyUrl ? this.proxyUrl : this.endpoint
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const response = await fetch(target, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...this.headers
        },
        body: payloadBuffer,
        signal: controller.signal
      })
      if (response.status < 200 || response.status >= 300) {
        throw new Error('Endpoint rejected audit batch with HTTP ' + response.status)
      }
      return { statusCode: response.status }
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Returns current buffer usage statistics.
   *
   * @returns {Object} Buffer stats
   */
  stats() {
    return {
      entry_count: this.queue.length,
      used_bytes: this.usedBytes,
      capacity_bytes: this.capacity,
      dropped_count: this.droppedCount
    }
  }

  /**
   * Clears all buffered audit events.
   */
  clear() {
    this.queue = []
    this.usedBytes = 0
    this.droppedCount = 0
  }

  /**
   * Performs graceful shutdown by stopping the timer and executing a final flush.
   *
   * @returns {Promise<Object>} Final flush result
   */
  async shutdown() {
    this.stopTimer()
    return await this.flush()
  }

}

export const audit = new AuditBuffer()
export const globalAuditBuffer = audit
