# Chapter 1: Architecture and Trinity

## 1.1 Instrumentation Trinity

The Instrumentation Trinity combines `Span`, `LogCtx`, and `Stack` into a single scoped execution boundary. Every operational path wraps business logic with these three primitives.

```mermaid
flowchart TD
  A[Ingress] --> B[Span.start]
  B --> C[LogCtx.builder]
  C --> D[Stack.push]
  D --> E[Business Logic]
  E --> F[span.end]
  F --> G[Log Output]
```

### 1.1.1 Trinity Invariants

1. Span name standard: lowercase dot-separated snake_case `<subsystem>.<operation>`.
2. LogCtx captures key-value pairs flowing via `AsyncLocalStorage`.
3. Stack captures logical call chain in `Class.method` format.
4. Span types: `SERVER`, `CLIENT`, `INTERNAL`, `PRODUCER`, `CONSUMER`, `TASK`.
5. Every catch block invokes `span.recordException(err)`.
6. No silent trinity: every instrumented phase emits at least one log.

## 1.2 SpanType Enumeration

| Value | Description |
| :--- | :--- |
| `SERVER` | Ingress HTTP or gRPC handler. |
| `CLIENT` | Egress network or database call. |
| `INTERNAL` | Internal processing. |
| `PRODUCER` | Message broker publishing. |
| `CONSUMER` | Queue consumption. |
| `TASK` | Scoped work unit. |

## 1.3 Trinity Scoped Execution

`Trinity.trace(name, attributes, callback, type)` starts a span, installs a log context, pushes a stack frame, runs the callback, records exceptions, and ends the span in a finally block.

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `name` | String | non-empty | Operation identifier. |
| `attributes` | Object | optional | Contextual attributes. |
| `callback` | Function | required | Async or sync callback receiving the span. |
| `type` | String | SpanType | Span type, defaults to `TASK`. |
