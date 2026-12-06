/**
 * Telemetry initialization and lifecycle management.
 * Initializes the OpenTelemetry SDK with an OTLP exporter, configures resource attributes,
 * wires tracer and meter providers, and provides the global logger instance.
 * A collector is optional: if endpoint is omitted or unreachable, telemetry operates in
 * standalone mode and log entries stay on stdout and in the circular buffer.
 *
 * @see ../docs/05-initialization-and-runtime.md
 */

import { trace, metrics } from '@opentelemetry/api'
import { setTracerProvider, setMeterProvider, setGlobalLogger } from './span.js'
import { MetricRegistry } from './metric-registry.js'
import { Logger } from './logger.js'
import { TELEMETRY_FLUSH_INTERVAL, OTLP_EXPORT_TIMEOUT } from './constants.js'
import { isCollectorReachable, setCollectorReachable, getCircularBuffer } from './buffer.js'

// Static

let sdk = null
let logger = null
let healthTimer = null

/**
 * Initializes the telemetry subsystem.
 * Validates the configuration, creates the global logger, configures resource attributes,
 * creates the OpenTelemetry SDK instance when an endpoint is provided, and wires the
 * tracer and meter providers.
 *
 * @param {Object} options - Initialization options
 * @param {string} options.serviceName - Service name recorded as the `service.name` resource attribute (required)
 * @param {string|null} [options.endpoint=null] - OTLP collector endpoint URL (optional)
 * @param {string|null} [options.token=null] - Authorization token for the OTLP exporter (optional)
 * @param {Object|null} [options.resourceAttributes=null] - Extra resource attributes recorded on every signal (optional)
 * @returns {Promise<Object>} Handle with a shutdown function that gracefully stops telemetry
 * @throws {TypeError} If a provided parameter has an invalid type
 */
export async function init({
  serviceName,
  endpoint = null,
  token = null,
  resourceAttributes = null
}) {
  // Verifications
  if (!serviceName || typeof serviceName !== 'string') {
    throw new TypeError('serviceName must be a non-empty string')
  } else if (endpoint !== null && endpoint !== undefined && typeof endpoint !== 'string') {
    throw new TypeError('endpoint must be a string when provided')
  } else if (token !== null && token !== undefined && typeof token !== 'string') {
    throw new TypeError('token must be a string when provided')
  } else if (resourceAttributes !== null && resourceAttributes !== undefined && (typeof resourceAttributes !== 'object' || Array.isArray(resourceAttributes))) {
    throw new TypeError('resourceAttributes must be an object when provided')
  }

  const attributes = { ...(resourceAttributes || {}), 'service.name': serviceName }
  const cleanEndpoint = (typeof endpoint === 'string' && endpoint.trim() !== '') ? endpoint.trim() : null
  const cleanToken = (typeof token === 'string' && token.trim() !== '') ? token.trim() : null

  logger = new Logger(serviceName)
  setGlobalLogger(logger)

  // Standalone mode when the collector is not configured
  if (!cleanEndpoint) {
    setCollectorReachable(false)
    logger.info().log('telemetry initialised: service=' + serviceName + ' (standalone mode, no collector endpoint configured)')

    return {
      async shutdown() {
        if (healthTimer) {
          clearInterval(healthTimer)
          healthTimer = null
        }
      }
    }
  }

  const healthUrl = cleanEndpoint.replace(':4317', ':4318').replace(/\/v1\/.+$/, '') + '/api/status'
  const fallbackUrl = cleanEndpoint.replace(':4317', ':4318').replace(/\/v1\/.+$/, '')

  let isReachable = false
  let probeFailure = 'the probe returned no response'
  try {
    const res = await fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(2500) })
    if (res.status < 500) {
      isReachable = true
    } else {
      probeFailure = 'HTTP ' + res.status + ' ' + res.statusText
    }
  } catch (error) {
    probeFailure = error.message
    try {
      const res2 = await fetch(fallbackUrl, { method: 'GET', signal: AbortSignal.timeout(1500) })
      if (res2.status !== undefined) isReachable = true
    } catch (fallbackError) {
      probeFailure = error.message + ' on ' + healthUrl + ', and ' + fallbackError.message + ' on ' + fallbackUrl
    }
  }

  if (!isReachable) {
    setCollectorReachable(false)
    logger.warn()
      .log('the health probe of the collector at ' + cleanEndpoint + ' failed (' + probeFailure + '), so telemetry starts in standalone mode and buffers logs in the circular buffer until a later probe succeeds')
  } else {
    setCollectorReachable(true)
    logger.info().log('telemetry initialised: service=' + serviceName + ' (collector connected at ' + cleanEndpoint + ')')
  }

  healthTimer = setInterval(async () => {
    let reachableNow = false
    let probeFailure = 'the probe returned no response'
    try {
      const res = await fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(2000) })
      if (res.status < 500) {
        reachableNow = true
      } else {
        probeFailure = 'HTTP ' + res.status + ' ' + res.statusText
      }
    } catch (error) {
      probeFailure = error.message
    }

    const wasReachable = isCollectorReachable()
    if (!wasReachable && reachableNow) {
      setCollectorReachable(true)
      const buffer = getCircularBuffer()
      const stats = buffer.stats()
      if (stats.entry_count > 0) {
        logger.info().log('the collector at ' + cleanEndpoint + ' recovered after ' + stats.entry_count + ' buffered log entries (' + stats.used_bytes + ' bytes), so the circular buffer was drained to stdout and new logs go to the collector again')
        buffer.drain(entry => {
          console.log(entry)
        })
      }
    } else if (wasReachable && !reachableNow) {
      setCollectorReachable(false)
      logger.severe().log('the health probe to ' + healthUrl + ' failed (' + probeFailure + '), so the collector at ' + cleanEndpoint + ' is no longer receiving logs and they are buffered in the circular buffer until a later probe succeeds')
    }
  }, TELEMETRY_FLUSH_INTERVAL)
  if (healthTimer && typeof healthTimer.unref === 'function') {
    healthTimer.unref()
  }

  try {
    const { NodeSDK } = await import('@opentelemetry/sdk-node')
    const { Resource } = await import('@opentelemetry/resources')
    const { PeriodicExportingMetricReader } = await import('@opentelemetry/sdk-metrics')
    const { OTLPMetricExporter } = await import('@opentelemetry/exporter-metrics-otlp-http')

    const resource = Resource.default().merge(new Resource(attributes))

    const metricExporter = new OTLPMetricExporter({
      url: cleanEndpoint,
      headers: cleanToken ? { authorization: cleanToken } : {},
      timeoutMillis: OTLP_EXPORT_TIMEOUT
    })

    const metricReader = new PeriodicExportingMetricReader({
      exporter: metricExporter,
      exportIntervalMillis: TELEMETRY_FLUSH_INTERVAL
    })

    sdk = new NodeSDK({
      resource: resource,
      metricReader: metricReader
    })

    sdk.start()

    if (trace && typeof trace.getTracerProvider === 'function') {
      setTracerProvider(trace.getTracerProvider())
    }
    if (metrics && typeof metrics.getMeterProvider === 'function') {
      setMeterProvider(metrics.getMeterProvider())
      MetricRegistry.setMeterProvider(metrics.getMeterProvider())
    }
  } catch (err) {
    logger.warn().cause(err).log('the OpenTelemetry SDK modules could not be loaded, so spans and metrics are not exported: ' + err.message)
  }

  return {
    async shutdown() {
      if (healthTimer) {
        clearInterval(healthTimer)
        healthTimer = null
      }
      if (sdk) {
        try {
          await sdk.shutdown()
          logger.info().log('telemetry shut down gracefully after flushing the exporter')
        } catch (error) {
          logger.severe().cause(error).log('telemetry shutdown failed because the exporter did not flush: ' + error.message)
          throw error
        }
      }
    }
  }
}

/**
 * Returns the global logger instance.
 *
 * @returns {Logger} The global logger instance
 * @throws {Error} If telemetry has not been initialised
 */
export function getLogger() {
  if (!logger) {
    throw new Error('telemetry not initialised - call init() first')
  }
  return logger
}
