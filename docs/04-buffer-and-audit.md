# Chapter 4: Buffer and Audit

## 4.1 CircularLogBuffer

Pre-allocated fixed-size buffer storing UTF-8 JSON entries with uint32 length prefixes. Evicts oldest entries on overflow. Capacity is configurable with a default of 16 MB.

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `capacity` | Integer | > 0 | Buffer capacity in bytes. |
| `used_bytes` | Integer | >= 0 | Currently used bytes. |
| `entry_count` | Integer | >= 0 | Stored entries. |

## 4.2 AuditBuffer

Bounded in-memory queue for audit events with periodic dispatch via fetch. Capacity defaults to 4 MB. Supports `record`, `flush`, `stats`, `clear`, `shutdown`, and timer control. When an event omits `actor`, the buffer attributes it to the `defaultActor` passed to the constructor or to `init()`; with no default actor configured, an event without `actor` is rejected.

`headers` (constructor and `init()`) adds request headers to every dispatch, which is how an authenticated endpoint receives its credential, for example `{ Authorization: 'NodeKey <key>' }`. Dispatch sets `Content-Type` and the configured headers and never sets `Content-Length`, so the code also runs on runtimes that own the fetch implementation, such as Cloudflare Workers.

### 4.2.1 Event Schema

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `type` | String | non-empty | Event classification. |
| `action` | String | non-empty | Operation performed. |
| `target` | String | non-empty | Subject identifier. |
| `metadata` | Object | required | Contextual metadata. |
| `actor` | Object | {type,name,id} | Invoking actor. |
| `timestamp` | Integer | ms | Event time. |

## 4.3 Dispatch Flow

```mermaid
sequenceDiagram
  participant App
  participant Buffer
  participant Endpoint
  App->>Buffer: record(event)
  Buffer->>Buffer: evict if needed
  App->>Buffer: flush()
  Buffer->>Endpoint: POST batch
```

## 4.4 Direct Compatibility with cloudflare-nodes Audit Ingestion

`AuditBuffer` is a direct client for the audit endpoints of the `cloudflare-nodes` worker: no adapter and no extra dependency. The dispatch body is the `{ events: [...] }` envelope that `POST /audit` reads, each event matches the record `AuditLog.append` validates, and both sides cap a batch at 1024 events.

Three things decide whether the worker accepts a batch:

| Requirement | Where it comes from |
| :--- | :--- |
| A node key, because the route is internal | `headers: { Authorization: 'NodeKey ' + nodeKey }` |
| `type` in screaming snake case (`^[A-Z][A-Z0-9_]*$`) | chosen by the caller; any other value is discarded |
| `timestamp` as integer milliseconds | produced by `record()` |

```js
import { audit } from 'telemetry/audit'

audit.init({
  endpoint: 'https://edge.example.com/audit',
  defaultActor: { type: 'node', name: 'checkout-01', id: nodeId },
  headers: { Authorization: 'NodeKey ' + nodeKey }
})
audit.record({ type: 'CHECKOUT_EVENT', action: 'order_placed', target: orderId, metadata: { amount_cents: 15000 } })
```

The worker answers `HTTP 200` with `{ success: true, data: { ingested, discarded } }`, so a flush that succeeds proves the batch was received, not that every event was stored: malformed records are counted in `discarded` and never retried.
