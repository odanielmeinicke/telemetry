# Chapter 2: Logging and Context

## 2.1 Structured JSON Logging

All log records emit as single-line JSON to stdout. Mandatory envelope fields:

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `timestamp` | String | ISO 8601 UTC | Emission time. |
| `level` | String | DEBUG, INFO, WARN, ERROR, FATAL | Severity level. |
| `message` | String | uppercase snake_case | Operational description. |
| `service` | String | non-empty | Service identifier. |
| `trace_id` | String | hex | OpenTelemetry trace id when active. |
| `span_id` | String | hex | OpenTelemetry span id when active. |

## 2.2 LogCtx

`LogCtx` wraps `AsyncLocalStorage` and exposes `builder()`, `create()`, `current()`, `runWith()`. The builder supports `put(key, value)` and `putAll(object)`. Scopes support `put`, `uninstall`, and disposal.

## 2.3 Stack

`Stack` maintains named scope frames with unique ids and timestamps. Supports `push`, `pushScope`, `create`, `run`, `runWith`, `current`, and `resetCounter`.

## 2.4 Logger

`Logger` provides `trace`, `debug`, `info`, `warn`, `severe`, and `error` methods returning a builder with `attribute`, `attributes`, `cause`, and `log`. The builder emits through `Logger.emit`, injecting active context, stack, and trace ids.
