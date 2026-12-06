# Chapter 0: Organization

## 0.1 Purpose

`@velozitty/telemetry` provides distributed tracing, structured JSON logging, asynchronous context propagation, metrics, a circular log buffer, and audit dispatch for Velozitty services. It is the canonical observability package consumed by Node.js services and edge workers.

## 0.2 Module

Package name: `@velozitty/telemetry`. Entry point: `src/index.js`. Type: ESM. Runtime dependencies: OpenTelemetry SDK and API packages. Zero Node-only dependencies beyond `node:async_hooks` and `node:process`.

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
| `./init` | Node initialization. |
| `./init-edge` | Edge initialization. |
| `./trinity` | `Trinity` scoped instrumentation. |

## 0.4 Conventions

- ESM only.
- No `switch` statements.
- Markers: `// Static`, `// Object`, `// Getters`, `// Public Methods`, `// Private Methods`, `// Utilities`, `// Verifications`.
- JSDoc with `@see` where cross-references apply.
- Web APIs (fetch, TextEncoder, Uint8Array) for edge portability.
