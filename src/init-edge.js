/**
 * Edge runtime telemetry initialization.
 * Workerd-compatible variant of init.js: no OTel SDK, no gRPC. Provides
 * lightweight tracer and meter providers satisfying the minimal API surface
 * used by Span/MetricRegistry, and exports OTLP/HTTP JSON payloads via fetch.
 * The public contract (trinity, SpanType, Logger, MetricRegistry) is identical
 * to the Node runtime - only the transport changes.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { setTracerProvider, setMeterProvider, setGlobalLogger } from './span.js'
import { MetricRegistry } from './metric-registry.js'
import { Logger } from './logger.js'
import { OTLP_EXPORT_TIMEOUT, METRIC_NAME_PREFIX } from './constants.js'

// Static

let logger = null
let config = null
const spanBuffer = []
const metricBuffer = []

/**
 * Initializes edge telemetry with lightweight providers.
 *
 * @param {Object} options - Initialization options
 * @param {string} options.serviceName - Service name for resource identification (required)
 * @param {string|null} [options.endpoint=null] - OTLP/HTTP collector base URL (optional)
 * @param {string|null} [options.token=null] - Authorization token (optional)
 * @param {string} options.nodeId - Node identifier (required)
 * @param {string} options.module - Module name (required)
 * @throws {TypeError} If any required parameter is missing or of invalid type
 */
export function initEdge({ serviceName, endpoint = null, token = null, nodeId, module }) {
  if (!serviceName || typeof serviceName !== 'string') {
    throw new TypeError('serviceName must be a non-empty string')
  } else if (endpoint !== null && endpoint !== undefined && (typeof endpoint !== 'string' || endpoint.trim() === '')) {
    throw new TypeError('endpoint must be a non-empty string when provided')
  } else if (token !== null && token !== undefined && typeof token !== 'string') {
    throw new TypeError('token must be a string when provided')
  } else if (!nodeId || typeof nodeId !== 'string') {
    throw new TypeError('nodeId must be a non-empty string')
  } else if (!module || typeof module !== 'string') {
    throw new TypeError('module must be a non-empty string')
  }

  const cleanEndpoint = (typeof endpoint === 'string' && endpoint.trim() !== '') ? endpoint.trim() : null
  const cleanToken = (typeof token === 'string' && token.trim() !== '') ? token.trim() : null

  config = { serviceName, endpoint: cleanEndpoint, token: cleanToken, nodeId, module }
  logger = new Logger(serviceName)
  setGlobalLogger(logger)

  const provider = buildProviders()
  setTracerProvider(provider)
  setMeterProvider(provider)
  MetricRegistry.setMeterProvider(provider)

  logger.info().log('Telemetry initialised (edge): service=' + serviceName + ' node=' + nodeId + ' module=' + module)
}

/**
 * Returns the global logger instance.
 *
 * @returns {Logger} The global logger
 * @throws {Error} If telemetry has not been initialised
 */
export function getLogger() {
  if (!logger) {
    throw new Error('telemetry not initialised - call initEdge() first')
  }
  return logger
}

/**
 * Flushes buffered spans and metrics to the OTLP collector over HTTP.
 * Designed for ctx.waitUntil(flush()) at the end of a worker fetch, because
 * workerd has no background timers - export happens per request lifecycle.
 *
 * @returns {Promise<void>}
 */
export async function flush() {
  if (!config) {
    return
  }

  const spans = spanBuffer.splice(0, spanBuffer.length)
  const metrics = metricBuffer.splice(0, metricBuffer.length)

  if (!config.endpoint) {
    return
  }

  const jobs = []
  if (spans.length > 0) {
    jobs.push(post('/v1/traces', tracePayload(spans)))
  }
  if (metrics.length > 0) {
    jobs.push(post('/v1/metrics', metricPayload(metrics)))
  }

  for (const job of jobs) {
    try {
      await job
    } catch {
      // Ignored in edge runtime when collector is absent
    }
  }
}

// Providers

function buildProviders() {
  return {
    getTracer() {
      return {
        startSpan(name, options) {
          const record = {
            name,
            attributes: { ...((options && options.attributes) || {}) },
            events: [],
            status: null,
            startedAt: Date.now()
          }
          return {
            recordException(error) {
              record.events.push({ name: 'exception', attributes: { 'error.message': error.message, 'error.stack': error.stack }, time: Date.now() })
            },
            setAttributes(attrs) {
              Object.assign(record.attributes, attrs)
            },
            setStatus(status) {
              record.status = status
            },
            addEvent(event, attrs) {
              record.events.push({ name: event, attributes: attrs || {}, time: Date.now() })
            },
            end() {
              record.endedAt = Date.now()
              spanBuffer.push(record)
            }
          }
        }
      }
    },
    getMeter() {
      return {
        createCounter(name, options) {
          return {
            add(value) {
              metricBuffer.push({ kind: 'counter', name, description: options.description, unit: options.unit, value, ts: Date.now() })
            }
          }
        },
        createHistogram(name, options) {
          return {
            record(value) {
              metricBuffer.push({ kind: 'histogram', name, description: options.description, unit: options.unit, value, ts: Date.now() })
            }
          }
        },
        createObservableGauge(name, options) {
          return {
            addCallback(callback) {
              const observations = []
              callback({ observe: (value) => observations.push(value) })
              for (const value of observations) {
                metricBuffer.push({ kind: 'gauge', name, description: options.description, unit: options.unit, value, ts: Date.now() })
              }
            }
          }
        }
      }
    }
  }
}

// OTLP/HTTP payloads

function resource() {
  return {
    attributes: [
      attr('service.name', config.serviceName),
      attr('velozitty.node_id', config.nodeId),
      attr('velozitty.module', config.module)
    ]
  }
}

function tracePayload(spans) {
  return {
    resource_spans: [{
      resource: resource(),
      scope_spans: [{
        scope: { name: METRIC_NAME_PREFIX },
        spans: spans.map(s => ({
          name: s.name,
          start_time_unix_nano: String(s.startedAt * 1000000),
          end_time_unix_nano: String(s.endedAt * 1000000),
          kind: s.attributes['span.type'] === 'SERVER' ? 2 : (s.attributes['span.type'] === 'CLIENT' ? 3 : 1),
          attributes: Object.entries(s.attributes).map(([key, value]) => attr(key, String(value))),
          events: s.events.map(e => ({
            name: e.name,
            time_unix_nano: String(e.time * 1000000),
            attributes: Object.entries(e.attributes).map(([key, value]) => attr(key, String(value)))
          })),
          status: s.status ? { code: s.status.code, message: s.status.message } : { code: 1 }
        }))
      }]
    }]
  }
}

function metricPayload(metrics) {
  const dataPoints = metrics.map(m => ({
    as_double: m.value,
    time_unix_nano: String(m.ts * 1000000)
  }))

  return {
    resource_metrics: [{
      resource: resource(),
      scope_metrics: [{
        scope: { name: METRIC_NAME_PREFIX },
        metrics: metrics.map((m, index) => ({
          name: m.name,
          description: m.description,
          unit: m.unit,
          sum: { dataPoints: [dataPoints[index]], aggregation_temporality: 2, is_monotonic: m.kind === 'counter' }
        }))
      }]
    }]
  }
}

function attr(key, value) {
  return { key, value: { string_value: value } }
}

async function post(path, payload) {
  if (!config || !config.endpoint) return
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), OTLP_EXPORT_TIMEOUT)
  try {
    const response = await fetch(config.endpoint + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'authorization': config.token },
      body: JSON.stringify(payload),
      signal: controller.signal
    })
    if (!response.ok) {
      // Ignored in edge runtime
    }
  } catch {
    // Ignore OTLP errors
  } finally {
    clearTimeout(timeout)
  }
}
