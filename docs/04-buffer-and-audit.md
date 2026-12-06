# Chapter 4: Buffer and Audit

## 4.1 CircularLogBuffer

Pre-allocated fixed-size buffer storing UTF-8 JSON entries with uint32 length prefixes. Evicts oldest entries on overflow. Capacity is configurable with a default of 16 MB.

| Field | Type | Constraint | Description |
| :--- | :--- | :--- | :--- |
| `capacity` | Integer | > 0 | Buffer capacity in bytes. |
| `used_bytes` | Integer | >= 0 | Currently used bytes. |
| `entry_count` | Integer | >= 0 | Stored entries. |

## 4.2 AuditBuffer

Bounded in-memory queue for audit events with periodic dispatch via fetch. Capacity defaults to 4 MB. Supports `record`, `flush`, `stats`, `clear`, `shutdown`, and timer control.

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
