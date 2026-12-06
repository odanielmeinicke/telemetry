/**
 * Metric registry for OpenTelemetry instruments.
 * Provides counter, gauge, and histogram instruments with automatic deduplication.
 * Instruments are declared once as static fields and reused across the application.
 * All metrics are auto-exported to OpenTelemetry (SigNoz) by the Telemetry subsystem.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { metrics } from '@opentelemetry/api'
import { METRIC_NAME_PREFIX } from './constants.js'

// Static

let declared = null
let meterProvider = null
let instruments = null

export class MetricRegistry {

  // Public Methods

  /**
   * Creates or retrieves a counter instrument.
   * Counters are monotonic totals (requests handled, errors, etc.).
   * The registry recycles instruments by name - never create per call.
   *
   * @param {string} name - Metric name in dot-separated snake_case (e.g., 'edge.router.routed')
   * @param {string} description - Human-readable description of what this metric measures
   * @param {string} unit - OpenTelemetry unit (e.g., '{tasks}', '1', 'By')
   * @returns {{inc: function(number): void, add: function(number): void}} Counter interface
   * @throws {TypeError} If name, description, or unit are missing or not strings
   * @throws {Error} If an instrument with the same name and type already exists with different parameters
   */
  static counter(name, description, unit) {
    const meter = MetricRegistry.getMeter()
    const key = 'counter:' + name
    if (MetricRegistry.instruments && MetricRegistry.instruments.has(key)) {
      const cached = MetricRegistry.instruments.get(key)
      if (cached.description !== description || cached.unit !== unit) {
        throw new Error('instrument already declared with different parameters: ' + key)
      }
      return cached
    }
    MetricRegistry.validateDeclaration(key, name, description, unit)

    const counter = meter.createCounter(name, { description, unit })
    const wrapped = MetricRegistry.wrapCounter(counter, key, name, { description, unit })
    wrapped.description = description
    wrapped.unit = unit
    MetricRegistry.markDeclared(key)
    MetricRegistry.cacheInstrument(key, wrapped)

    return wrapped
  }

  /**
   * Wraps an OpenTelemetry counter with a simplified interface.
   *
   * @param {Object} counter - The OpenTelemetry counter
   * @param {string} _key - Registry key for deduplication
   * @param {string} [name] - Metric name for lazy provider rebinding
   * @param {Object} [options] - Metric options for lazy provider rebinding
   * @returns {{inc: function(number): void, add: function(number): void, _rebind?: function(Object): void}} Simplified counter
   */
  static wrapCounter(counter, _key, name = '', options = {}) {
    let delegate = counter
    return {
      inc: (n = 1) => { delegate.add(n) },
      add: (n) => { delegate.add(n) },
      _rebind: (meter) => {
        if (name && meter && typeof meter.createCounter === 'function') {
          delegate = meter.createCounter(name, options)
        }
      }
    }
  }

  /**
   * Creates or retrieves a gauge instrument.
   * Gauges report a current measurable state (pool depth, active sessions, etc.).
   * The registry recycles instruments by name - never create per call.
   *
   * @param {string} name - Metric name in dot-separated snake_case
   * @param {string} description - Human-readable description
   * @param {string} unit - OpenTelemetry unit
   * @returns {{set: function(number): void}} Gauge interface
   * @throws {TypeError} If name, description, or unit are missing or not strings
   * @throws {Error} If an instrument with the same name and type already exists with different parameters
   */
  static gauge(name, description, unit) {
    const meter = MetricRegistry.getMeter()
    const key = 'gauge:' + name
    if (MetricRegistry.instruments && MetricRegistry.instruments.has(key)) {
      const cached = MetricRegistry.instruments.get(key)
      if (cached.description !== description || cached.unit !== unit) {
        throw new Error('instrument already declared with different parameters: ' + key)
      }
      return cached
    }
    MetricRegistry.validateDeclaration(key, name, description, unit)

    const gauge = meter.createObservableGauge(name, { description, unit })
    const wrapped = MetricRegistry.wrapGauge(gauge, key, name, { description, unit })
    wrapped.description = description
    wrapped.unit = unit
    MetricRegistry.markDeclared(key)
    MetricRegistry.cacheInstrument(key, wrapped)

    return wrapped
  }

  /**
   * Wraps an OpenTelemetry observable gauge with a simplified interface.
   * Stores the current value in a single scoped cell observed on scrape, avoiding callback accumulation.
   *
   * @param {Object} gauge - The OpenTelemetry gauge
   * @param {string} _key - Registry key for deduplication
   * @param {string} [name] - Metric name for lazy provider rebinding
   * @param {Object} [options] - Metric options for lazy provider rebinding
   * @returns {{set: function(number): void, _rebind?: function(Object): void}} Simplified gauge
   */
  static wrapGauge(gauge, _key, name = '', options = {}) {
    let currentValue = 0
    const attach = (g) => {
      if (g && typeof g.addCallback === 'function') {
        g.addCallback((result) => {
          result.observe(currentValue)
        })
      }
    }
    attach(gauge)
    return {
      set: (value) => {
        currentValue = value
      },
      _rebind: (meter) => {
        if (name && meter && typeof meter.createObservableGauge === 'function') {
          attach(meter.createObservableGauge(name, options))
        }
      }
    }
  }

  /**
   * Creates or retrieves a histogram instrument.
   * Histograms record bucketed distributions (latency, payload sizes, etc.).
   * The registry recycles instruments by name - never create per call.
   *
   * @param {string} name - Metric name in dot-separated snake_case
   * @param {string} description - Human-readable description
   * @param {string} unit - OpenTelemetry unit (e.g., 'ms', 'By')
   * @param {number[]} [boundaries] - Explicit bucket boundaries (default: [10, 50, 100, 500, 1000, 5000])
   * @returns {{record: function(number): void}} Histogram interface
   * @throws {TypeError} If name, description, or unit are missing or not strings
   * @throws {Error} If an instrument with the same name and type already exists with different parameters
   */
  static histogram(name, description, unit, boundaries) {
    const bounds = Array.isArray(boundaries) ? boundaries : [10, 50, 100, 500, 1000, 5000]
    const meter = MetricRegistry.getMeter()
    const key = 'histogram:' + name
    if (MetricRegistry.instruments && MetricRegistry.instruments.has(key)) {
      const cached = MetricRegistry.instruments.get(key)
      const cachedBounds = cached.boundaries || [10, 50, 100, 500, 1000, 5000]
      if (cached.description !== description || cached.unit !== unit || JSON.stringify(cachedBounds) !== JSON.stringify(bounds)) {
        throw new Error('instrument already declared with different parameters: ' + key)
      }
      return cached
    }
    MetricRegistry.validateDeclaration(key, name, description, unit)

    const hist = meter.createHistogram(name, { description, unit, boundaries: { explicit: bounds } })
    const wrapped = MetricRegistry.wrapHistogram(hist, key, name, { description, unit, boundaries: { explicit: bounds } })
    wrapped.description = description
    wrapped.unit = unit
    wrapped.boundaries = bounds
    MetricRegistry.markDeclared(key)
    MetricRegistry.cacheInstrument(key, wrapped)

    return wrapped
  }

  /**
   * Wraps an OpenTelemetry histogram with a simplified interface.
   *
   * @param {Object} hist - The OpenTelemetry histogram
   * @param {string} _key - Registry key for deduplication
   * @param {string} [name] - Metric name for lazy provider rebinding
   * @param {Object} [options] - Metric options for lazy provider rebinding
   * @returns {{record: function(number): void, _rebind?: function(Object): void}} Simplified histogram
   */
  static wrapHistogram(hist, _key, name = '', options = {}) {
    let delegate = hist
    return {
      record: (value) => { delegate.record(value) },
      _rebind: (meter) => {
        if (name && meter && typeof meter.createHistogram === 'function') {
          delegate = meter.createHistogram(name, options)
        }
      }
    }
  }

  /**
   * Returns the OpenTelemetry meter for this registry.
   *
   * @returns {Object} The OpenTelemetry meter
   */
  static getMeter() {
    if (MetricRegistry.meterProvider && typeof MetricRegistry.meterProvider.getMeter === 'function') {
      return MetricRegistry.meterProvider.getMeter(METRIC_NAME_PREFIX)
    }
    return metrics.getMeter(METRIC_NAME_PREFIX)
  }

  /**
   * Sets the OpenTelemetry meter provider.
   * Called by init() after SDK initialization.
   *
   * @param {Object} provider - The OpenTelemetry meter provider
   */
  static setMeterProvider(provider) {
    MetricRegistry.meterProvider = provider
    if (provider && MetricRegistry.instruments) {
      const meter = MetricRegistry.getMeter()
      for (const inst of MetricRegistry.instruments.values()) {
        if (inst && typeof inst._rebind === 'function') {
          inst._rebind(meter)
        }
      }
    }
  }

  // Private Methods

  /**
   * Validates that an instrument declaration is consistent and not duplicated.
   *
   * @param {string} key - Registry key
   * @param {string} name - Instrument name
   * @param {string} description - Instrument description
   * @param {string} unit - Instrument unit
   * @throws {TypeError} If name, description, or unit are missing or not strings
   * @throws {Error} If an instrument with the same key is already declared
   */
  static validateDeclaration(key, name, description, unit) {
    if (MetricRegistry.declared && MetricRegistry.declared.has(key)) {
      throw new Error('instrument already declared: ' + key)
    } else if (!name || typeof name !== 'string') {
      throw new TypeError('instrument name must be a non-empty string')
    } else if (!description || typeof description !== 'string') {
      throw new TypeError('instrument description must be a non-empty string')
    } else if (!unit || typeof unit !== 'string') {
      throw new TypeError('instrument unit must be a non-empty string')
    }
  }

  /**
   * Marks an instrument key as declared in the registry.
   *
   * @param {string} key - Registry key
   */
  static markDeclared(key) {
    if (!MetricRegistry.declared) {
      MetricRegistry.declared = new Set()
    }
    MetricRegistry.declared.add(key)
  }

  static cacheInstrument(key, instrument) {
    if (!MetricRegistry.instruments) {
      MetricRegistry.instruments = new Map()
    }
    MetricRegistry.instruments.set(key, instrument)
  }

}

Object.defineProperty(MetricRegistry, 'declared', {
  get: () => declared,
  set: (v) => { declared = v }
})

Object.defineProperty(MetricRegistry, 'meterProvider', {
  get: () => meterProvider,
  set: (v) => { meterProvider = v }
})

Object.defineProperty(MetricRegistry, 'instruments', {
  get: () => instruments,
  set: (v) => { instruments = v }
})
