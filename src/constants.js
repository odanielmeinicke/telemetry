/**
 * Telemetry constants for Velozitty.
 * Centralizes all configuration values to avoid magic numbers and enable easy tuning.
 * All durations are in milliseconds to match JavaScript conventions.
 *
 * @see https://github.com/velozitty/telemetry/blob/master/docs/01-architecture.md
 */

// Constants for telemetry system

export const TELEMETRY_FLUSH_INTERVAL = 10000
export const OTLP_EXPORT_TIMEOUT = 5000
export const HISTOGRAM_BOUNDARIES = [10, 50, 100, 500, 1000, 5000]
export const METRIC_NAME_PREFIX = 'velozitty'
export const AUDIT_BUFFER_CAPACITY_BYTES = 4 * 1024 * 1024
export const AUDIT_FLUSH_INTERVAL = 60000
export const AUDIT_DISPATCH_TIMEOUT = 5000
export const CIRCULAR_BUFFER_DEFAULT_CAPACITY_BYTES = 16 * 1024 * 1024

/**
 * Span type classification for OpenTelemetry.
 * Matches semantic conventions: SERVER for incoming requests, CLIENT for outgoing calls,
 * INTERNAL for internal processing, PRODUCER / CONSUMER for message queues, TASK for scoped work.
 */
export const SpanType = Object.freeze({
  SERVER: 'SERVER',
  CLIENT: 'CLIENT',
  INTERNAL: 'INTERNAL',
  PRODUCER: 'PRODUCER',
  CONSUMER: 'CONSUMER',
  TASK: 'TASK'
})
