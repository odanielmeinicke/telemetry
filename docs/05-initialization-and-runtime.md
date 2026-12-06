# Chapter 5: Initialization and Runtime

## 5.1 Node Initialization

`init(options)` validates configuration, initializes the audit buffer, creates the global logger, optionally connects to an OTLP collector, starts the OpenTelemetry SDK, and returns a shutdown handle.

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `serviceName` | String | non-empty | Service name. |
| `endpoint` | String | optional | OTLP collector endpoint. |
| `token` | String | optional | Authorization token. |
| `nodeId` | String | non-empty | Node identifier. |
| `module` | String | non-empty | Module name. |
| `proxyUrl` | String | non-empty | Egress forward proxy URL. |
| `domain` | String | default pertoapp.com.br | Platform domain. |
| `auditEndpoint` | String | optional | Audit target URL. |

## 5.2 Edge Initialization

`initEdge(options)` provides lightweight providers for workerd environments without the OpenTelemetry SDK. `flush()` exports buffered spans and metrics over HTTP and is intended for `ctx.waitUntil(flush())`.

## 5.3 Runtime Modes

```mermaid
flowchart LR
  A[init] --> B{endpoint}
  B -->|none| C[Standalone Mode]
  B -->|set| D[Collector Health Check]
  D --> E[SDK Start]
  F[initEdge] --> G[Lightweight Providers]
  G --> H[Per-Request Flush]
```
