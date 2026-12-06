/**
 * Pre-allocated circular binary log buffer for Velozitty telemetry.
 * Allocates a fixed-size memory region at construction time.
 * Stores variable-length UTF-8 encoded JSON log entries with uint32 length prefixes.
 * Performs deterministic FIFO eviction of the oldest entries when capacity is exceeded.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { CIRCULAR_BUFFER_DEFAULT_CAPACITY_BYTES } from './constants.js'

// Static

const LENGTH_HEADER_BYTES = 4
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

// Object

export class CircularLogBuffer {

  /**
   * Creates a new CircularLogBuffer with a pre-allocated memory region.
   *
   * @param {number} [capacity=CIRCULAR_BUFFER_DEFAULT_CAPACITY_BYTES] - Buffer capacity in bytes
   */
  constructor(capacity = CIRCULAR_BUFFER_DEFAULT_CAPACITY_BYTES) {
    // Verifications
    if (typeof capacity !== 'number' || capacity <= 0) {
      throw new TypeError('capacity must be a positive number')
    }

    this.capacity = capacity
    this.buffer = new Uint8Array(capacity)
    this.head = 0
    this.tail = 0
    this.usedBytes = 0
    this.entryCount = 0
  }

  // Public Methods

  /**
   * Appends a structured JSON log entry or string to the buffer.
   * If the buffer is full, evicts oldest entries from the tail until enough space is available.
   *
   * @param {string|Object} entry - Log entry string or JSON-serializable object
   * @returns {boolean} True if successfully stored
   */
  push(entry) {
    // Verifications
    if (!entry) {
      return false
    }

    const jsonStr = typeof entry === 'string' ? entry : JSON.stringify(entry)
    const entryBuf = textEncoder.encode(jsonStr)
    const entryLen = entryBuf.length
    const totalRequired = LENGTH_HEADER_BYTES + entryLen

    if (totalRequired > this.capacity) {
      throw new Error('entry exceeds maximum buffer capacity')
    }

    while (this.usedBytes + totalRequired > this.capacity) {
      this.#evictOldest()
    }

    const lenBytes = new Uint8Array(LENGTH_HEADER_BYTES)
    lenBytes[0] = (entryLen >>> 24) & 0xff
    lenBytes[1] = (entryLen >>> 16) & 0xff
    lenBytes[2] = (entryLen >>> 8) & 0xff
    lenBytes[3] = entryLen & 0xff
    this.#writeBytes(lenBytes)
    this.#writeBytes(entryBuf)

    this.usedBytes += totalRequired
    this.entryCount++
    return true
  }

  /**
   * Reads and evicts the oldest entry from the tail.
   *
   * @returns {string|null} Oldest log entry string, or null if buffer is empty
   */
  shift() {
    if (this.entryCount === 0 || this.usedBytes === 0) {
      return null
    }

    const lenHeader = this.#readBytes(LENGTH_HEADER_BYTES)
    const entryLen = (lenHeader[0] << 24) | (lenHeader[1] << 16) | (lenHeader[2] << 8) | (lenHeader[3] & 0xff)
    const payload = this.#readBytes(entryLen)
    const totalFreed = LENGTH_HEADER_BYTES + entryLen

    this.usedBytes = Math.max(0, this.usedBytes - totalFreed)
    this.entryCount = Math.max(0, this.entryCount - 1)

    return textDecoder.decode(payload)
  }

  /**
   * Evicts the oldest entry without returning its content.
   *
   * @private
   */
  #evictOldest() {
    if (this.entryCount === 0) {
      this.head = 0
      this.tail = 0
      this.usedBytes = 0
      return
    }

    const lenHeader = this.#readBytes(LENGTH_HEADER_BYTES)
    const entryLen = (lenHeader[0] << 24) | (lenHeader[1] << 16) | (lenHeader[2] << 8) | (lenHeader[3] & 0xff)
    this.#advanceTail(entryLen)

    this.usedBytes = Math.max(0, this.usedBytes - (LENGTH_HEADER_BYTES + entryLen))
    this.entryCount = Math.max(0, this.entryCount - 1)
  }

  /**
   * Writes bytes at the head position, wrapping around if needed.
   *
   * @private
   * @param {Uint8Array} data - Bytes to write
   */
  #writeBytes(data) {
    const len = data.length
    const end = this.head + len

    if (end <= this.capacity) {
      this.buffer.set(data, this.head)
      this.head = (end === this.capacity) ? 0 : end
    } else {
      const firstChunk = this.capacity - this.head
      this.buffer.set(data.subarray(0, firstChunk), this.head)
      const secondChunk = len - firstChunk
      this.buffer.set(data.subarray(firstChunk, len), 0)
      this.head = secondChunk
    }
  }

  /**
   * Reads bytes from the tail position, wrapping around if needed.
   *
   * @private
   * @param {number} length - Number of bytes to read
   * @returns {Uint8Array} Extracted bytes
   */
  #readBytes(length) {
    const out = new Uint8Array(length)
    const end = this.tail + length

    if (end <= this.capacity) {
      out.set(this.buffer.subarray(this.tail, end))
      this.tail = (end === this.capacity) ? 0 : end
    } else {
      const firstChunk = this.capacity - this.tail
      out.set(this.buffer.subarray(this.tail, this.capacity), 0)
      const secondChunk = length - firstChunk
      out.set(this.buffer.subarray(0, secondChunk), firstChunk)
      this.tail = secondChunk
    }

    return out
  }

  /**
   * Advances the tail pointer without copying data.
   *
   * @private
   * @param {number} length - Bytes to advance
   */
  #advanceTail(length) {
    this.tail = (this.tail + length) % this.capacity
  }

  /**
   * Drains all buffered entries and applies a flush handler to each one in chronological order.
   *
   * @param {Function} flushFn - Callback receiving each log string
   * @returns {number} Number of flushed entries
   */
  drain(flushFn) {
    let count = 0
    while (this.entryCount > 0) {
      const item = this.shift()
      if (item !== null && typeof flushFn === 'function') {
        flushFn(item)
      }
      count++
    }
    this.clear()
    return count
  }

  /**
   * Clears the buffer pointers without reallocating memory.
   */
  clear() {
    this.head = 0
    this.tail = 0
    this.usedBytes = 0
    this.entryCount = 0
  }

  /**
   * Returns current buffer utilization statistics.
   *
   * @returns {Object} Utilization stats
   */
  stats() {
    return {
      capacity_bytes: this.capacity,
      used_bytes: this.usedBytes,
      free_bytes: this.capacity - this.usedBytes,
      entry_count: this.entryCount,
      utilization_percent: Number(((this.usedBytes / this.capacity) * 100).toFixed(2))
    }
  }

}

// Pre-allocated instance initialized immediately on module load
export const globalLogBuffer = new CircularLogBuffer(CIRCULAR_BUFFER_DEFAULT_CAPACITY_BYTES)

let collectorReachable = true

export function isCollectorReachable() {
  return collectorReachable
}

export function setCollectorReachable(state) {
  collectorReachable = Boolean(state)
}

export function getCircularBuffer() {
  return globalLogBuffer
}
