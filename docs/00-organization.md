# Chapter 0: Organization

## 0.1 Purpose

`telemetry` provides distributed tracing, structured JSON logging, asynchronous context propagation, metrics, a circular log buffer, and audit batch dispatch.

## 0.2 Module

Package name: `telemetry`. Entry point: `src/index.js`. Type: ESM. Runtime dependency: `@opentelemetry/api`. The Node SDK, metric reader and OTLP metrics exporter are optional dependencies, loaded on demand by `init()`, so any runtime can import the core without them. Context propagation uses `AsyncLocalStorage`.

## 0.3 Exports

| Subpath | Description |
| :--- | :--- |
| `.` | Re-exports all public classes and functions. |
| `./constants` | Telemetry constants and `SpanType`. |
| `./span` | `Span`, providers, global logger accessors. |
| `./logctx` | `LogCtx` and async store. |
| `./stack` | `Stack` and async store. |
| `./logger` | `Logger` and builder. |
| `./metric-registry` | `MetricRegistry`. |
| `./buffer` | `CircularLogBuffer` and collector state. |
| `./audit` | `AuditBuffer` and global instance. |
| `./init` | Initialization. |
| `./trinity` | `Trinity` scoped instrumentation. |

## 0.4 Conventions

- ESM only.
- No `switch` statements.
- Markers: `// Static`, `// Object`, `// Getters`, `// Public Methods`, `// Private Methods`, `// Utilities`, `// Verifications`.
- JSDoc with `@see` where cross-references apply.
- Web APIs (fetch, TextEncoder, Uint8Array) for outbound I/O.
