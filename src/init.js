/**
 * Telemetry initialization and lifecycle management.
 * Initializes OpenTelemetry SDK with OTLP exporter, configures resource attributes,
 * wires tracer and meter providers, and provides the global logger instance.
 * SigNoz is optional: if endpoint and token are omitted or unreachable, telemetry operates in standalone mode.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

import { trace, metrics } from '@opentelemetry/api'
import { setTracerProvider, setMeterProvider, setGlobalLogger } from './span.js'
import { MetricRegistry } from './metric-registry.js'
import { Logger } from './logger.js'
import { TELEMETRY_FLUSH_INTERVAL, OTLP_EXPORT_TIMEOUT } from './constants.js'
import { isCollectorReachable, setCollectorReachable, getCircularBuffer } from './buffer.js'
import { audit } from './audit.js'

// Static

let sdk = null
let logger = null
let healthTimer = null

/**
 * Initializes the telemetry subsystem.
 * Validates required configuration, creates the OpenTelemetry SDK instance when endpoint is provided,
 * configures resource attributes (service name, node ID, module), and wires tracer/meter providers.
 *
 * @param {Object} options - Initialization options
 * @param {string} options.serviceName - Service name for resource identification (required)
 * @param {string|null} [options.endpoint=null] - OTLP collector endpoint URL (optional)
 * @param {string|null} [options.token=null] - Authorization token for OTLP exporter (optional)
 * @param {string} options.nodeId - Node identifier (required)
 * @param {string} options.module - Module name (required)
 * @param {string} options.proxyUrl - Egress forward proxy URL (required)
 * @param {string} [options.domain='pertoapp.com.br'] - Authoritative platform domain
 * @param {string|null} [options.auditEndpoint=null] - Target audit endpoint URL
 * @returns {Promise<Object>} Shutdown function to gracefully stop telemetry
 * @throws {TypeError} If any required parameter is missing or of invalid type
 */
export async function init({
  serviceName,
  endpoint = null,
  token = null,
  nodeId,
  module,
  proxyUrl,
  domain = 'pertoapp.com.br',
  auditEndpoint = null
}) {
  // Verifications
  if (!serviceName || typeof serviceName !== 'string') {
    throw new TypeError('serviceName must be a non-empty string')
  } else if (endpoint !== null && endpoint !== undefined && typeof endpoint !== 'string') {
    throw new TypeError('endpoint must be a string when provided')
  } else if (token !== null && token !== undefined && typeof token !== 'string') {
    throw new TypeError('token must be a string when provided')
  } else if (!nodeId || typeof nodeId !== 'string') {
    throw new TypeError('nodeId must be a non-empty string')
  } else if (!module || typeof module !== 'string') {
    throw new TypeError('module must be a non-empty string')
  } else if (!proxyUrl || typeof proxyUrl !== 'string') {
    throw new TypeError('proxyUrl must be a non-empty string')
  }

  audit.init({
    serviceName: serviceName,
    nodeId: nodeId,
    proxyUrl: proxyUrl,
    domain: domain,
    endpoint: auditEndpoint
  })

  if (typeof process !== 'undefined' && typeof process.once === 'function') {
    process.once('beforeExit', async () => {
      try {
        await audit.flush()
      } catch {
        // Suppress during process exit
      }
    })
  }

  logger = new Logger(serviceName)
  setGlobalLogger(logger)

  const cleanEndpoint = (typeof endpoint === 'string' && endpoint.trim() !== '') ? endpoint.trim() : null
  const cleanToken = (typeof token === 'string' && token.trim() !== '') ? token.trim() : null

  // Standalone mode when collector is not configured
  if (!cleanEndpoint) {
    setCollectorReachable(false)
    logger.info().log('Telemetry initialised: service=' + serviceName + ' node=' + nodeId + ' module=' + module + ' (standalone mode)')

    return {
      async shutdown() {
        try {
          await audit.shutdown()
        } catch (auditErr) {
          logger.warn().cause(auditErr).log('Audit shutdown flush failed: ' + auditErr.message)
        }
      }
    }
  }

  const healthUrl = cleanEndpoint.replace(':4317', ':4318').replace(/\/v1\/.+$/, '') + '/api/status'
  const fallbackUrl = cleanEndpoint.replace(':4317', ':4318').replace(/\/v1\/.+$/, '')

  let isReachable = false
  try {
    const res = await fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(2500) })
    if (res.status < 500) isReachable = true
  } catch {
    try {
      const res2 = await fetch(fallbackUrl, { method: 'GET', signal: AbortSignal.timeout(1500) })
      if (res2.status !== undefined) isReachable = true
    } catch {
      isReachable = false
    }
  }

  if (!isReachable) {
    setCollectorReachable(false)
    logger.warn()
      .log('Collector unreachable at ' + cleanEndpoint + '. Initializing node with circular log buffer.')
  } else {
    setCollectorReachable(true)
    logger.info().log('Telemetry initialised: service=' + serviceName + ' node=' + nodeId + ' module=' + module + ' (collector connected)')
  }

  healthTimer = setInterval(async () => {
    let reachableNow = false
    try {
      const res = await fetch(healthUrl, { method: 'GET', signal: AbortSignal.timeout(2000) })
      if (res.status < 500) reachableNow = true
    } catch {
      reachableNow = false
    }

    const wasReachable = isCollectorReachable()
    if (!wasReachable && reachableNow) {
      setCollectorReachable(true)
      const buffer = getCircularBuffer()
      const stats = buffer.stats()
      if (stats.entry_count > 0) {
        logger.info().log('Collector recovered. Flushing ' + stats.entry_count + ' buffered entries (' + stats.used_bytes + ' bytes)')
        buffer.drain(entry => {
          console.log(entry)
        })
      }
    } else if (wasReachable && !reachableNow) {
      setCollectorReachable(false)
      logger.severe().log('Collector stopped responding. Buffering logs into circular log buffer.')
    }
  }, 10000)
  if (healthTimer && typeof healthTimer.unref === 'function') {
    healthTimer.unref()
  }

  try {
    const { NodeSDK } = await import('@opentelemetry/sdk-node')
    const { Resource } = await import('@opentelemetry/resources')
    const { SemanticResourceAttributes } = await import('@opentelemetry/semantic-conventions')
    const { PeriodicExportingMetricReader } = await import('@opentelemetry/sdk-metrics')
    const { OTLPMetricExporter } = await import('@opentelemetry/exporter-metrics-otlp-http')

    const resource = Resource.default().merge(
      new Resource({
        [SemanticResourceAttributes.SERVICE_NAME]: serviceName,
        'velozitty.node_id': nodeId,
        'velozitty.module': module
      })
    )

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
    logger.warn().cause(err).log('OpenTelemetry SDK initialization failed: ' + err.message)
  }

  return {
    async shutdown() {
      if (healthTimer) {
        clearInterval(healthTimer)
        healthTimer = null
      }
      try {
        await audit.shutdown()
      } catch (auditErr) {
        logger.warn().cause(auditErr).log('Audit shutdown flush failed: ' + auditErr.message)
      }
      if (sdk) {
        try {
          await sdk.shutdown()
          logger.info().log('Telemetry shut down gracefully.')
        } catch (error) {
          logger.severe().cause(error).log('Telemetry shutdown failed.')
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
 */
export function getLogger() {
  if (!logger) {
    logger = new Logger('default')
  }
  return logger
}
