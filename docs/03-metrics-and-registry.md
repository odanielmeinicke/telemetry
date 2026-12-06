# Chapter 3: Metrics and Registry

## 3.1 Metric Types

- Counter: monotonic totals.
- Gauge: current point-in-time state.
- Histogram: distributions and latency.

## 3.2 MetricRegistry

Instruments are declared once as module-level constants and recycled by name. The registry exposes `counter(name, description, unit)`, `gauge(name, description, unit)`, and `histogram(name, description, unit, boundaries)`.

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `name` | String | dot-separated snake_case | Instrument name. |
| `description` | String | non-empty | Human-readable description. |
| `unit` | String | non-empty | OpenTelemetry unit. |
| `boundaries` | Array | numbers | Histogram explicit boundaries. |

## 3.3 Naming Standard

Metric names follow `<module>.<metric_name>`, scoped to the owning module and never repeated with the platform name because the collector separates services by `service.name`.

```mermaid
flowchart LR
  A[Declare Once] --> B[MetricRegistry]
  B --> C[OpenTelemetry Exporter]
  C --> D[SigNoz]
```
