# Chapter 2: Logging and Context

## 2.1 Structured JSON Logging

All log records emit as single-line JSON to stdout. Mandatory envelope fields:

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `timestamp` | String | ISO 8601 UTC | Emission time. |
| `level` | String | TRACE, DEBUG, INFO, WARN, ERROR, FATAL | Severity level. |
| `message` | String | descriptive sentence | What is happening: operation, entities, identifiers and consequence. |
| `service` | String | non-empty | Service identifier. |
| `trace_id` | String | hex | OpenTelemetry trace id when active. |
| `span_id` | String | hex | OpenTelemetry span id when active. |

The `message` starts in lowercase so log lines read as one continuous stream; only proper nouns (`OpenTelemetry`, `SigNoz`) and abbreviations (`GET`, `OTLP`, `HTTP`) keep their capitals.

The `message` carries the maximum relevant information about the event: the operation, the entities and identifiers involved, the counts, durations or limits that explain it, and what happens next. Bare event codes (`LEAD_CREATION_FAILED`), terse status tokens (`OK`) and level restatements are not valid messages. Values that also belong to `context`/`attributes` stay in the sentence too, because a log line must be understandable on its own.

## 2.2 LogCtx

`LogCtx` wraps an async context store (see [§2.5](#25-async-context-store)) and exposes `builder()`, `current()`, `runWith()`. The builder supports `put(key, value)` and `putAll(object)`.

## 2.3 Stack

`Stack` maintains named scope frames with unique ids and timestamps. Supports `run`, `runWith`, `current`, and `resetCounter`. Frames live in the same async context store as `LogCtx`.

## 2.4 Logger

`Logger` provides `trace`, `debug`, `info`, `warn`, `severe`, `error`, and `fatal` methods returning a builder with `attribute`, `attributes`, `cause`, and `log`. The builder emits through `Logger.emit`, injecting active context, stack, and trace ids.

## 2.5 Async Context Store

`LogCtx` and `Stack` each own an `AsyncLocalStorage` imported from `node:async_hooks`. That module is a Node.js builtin, so the library runs on Node.js and on any runtime that provides it.

On Cloudflare Workers it comes from the Node.js compatibility mode, which is enabled by default for compatibility dates of `2026-08-04` or later. A Worker on an earlier compatibility date adds `compatibility_flags = ["nodejs_compat"]` to its Wrangler configuration; `nodejs_als` is enough, since it enables only `node:async_hooks`. A Worker that opts out with `no_nodejs_compat` and `no_nodejs_compat_v2` cannot import the module, so `LogCtx` and `Stack` fail at startup on it.

The Workers implementation omits `AsyncLocalStorage.enterWith()`. This library no longer uses `enterWith()` at all: every API works through `AsyncLocalStorage.run()`, which is available on Cloudflare Workers. No API throws an enterWith-related error; all APIs provide per-request isolation on both Node.js and Cloudflare Workers.
