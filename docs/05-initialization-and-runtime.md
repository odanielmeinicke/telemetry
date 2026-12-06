# Chapter 5: Initialization and Runtime

## 5.1 Initialization

`init(options)` validates the configuration, creates the global logger, and optionally connects to an OTLP collector: it starts the OpenTelemetry SDK, wires the tracer and meter providers, and returns a shutdown handle. `getLogger()` throws when called before `init()`, because a logger with an invented service name would produce logs that cannot be attributed.

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `serviceName` | String | non-empty | Service name, recorded as the `service.name` resource attribute. |
| `endpoint` | String | optional | OTLP collector endpoint. |
| `token` | String | optional | Authorization header sent to the collector. |
| `resourceAttributes` | Object | optional | Extra resource attributes recorded on every signal. |

Anything the host wants to attribute beyond the service name — an instance identifier, a module, a region — goes into `resourceAttributes` as a standard OpenTelemetry attribute, for example `{ 'service.instance.id': 'a', 'service.module': 'b' }`. The library never invents those keys and has no default for them.

The audit buffer is not started by `init()`. A process that dispatches audit events configures `AuditBuffer` (or the shared `audit` instance) through its own `init({ endpoint, defaultActor })`, so the telemetry bootstrap carries no audit endpoint and no actor attribution.

## 5.2 Runtime Modes

```mermaid
flowchart LR
  A[init] --> B{endpoint}
  B -->|none| C[Standalone Mode]
  B -->|set| D[Collector Health Check]
  D --> E[SDK Start]
```

Standalone mode logs to stdout only and reports the collector as unreachable. When the collector becomes reachable again, the circular buffer is drained to stdout so no entry captured during the outage is lost.
