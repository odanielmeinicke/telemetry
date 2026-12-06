import { test, expect } from 'bun:test'
import { AuditBuffer } from '../src/audit.js'

test('record validates required fields', () => {
  const ab = new AuditBuffer({ capacity: 1024, defaultActor: { type: 'service', name: 'svc', id: 'n1' } })
  expect(() => ab.record(null)).toThrow()
  expect(() => ab.record({})).toThrow()
  expect(() => ab.record({ type: 'T', action: 'A', target: 't' })).toThrow()
  ab.record({ type: 'T', action: 'A', target: 't', metadata: {} })
  expect(ab.stats().entry_count).toBe(1)
})

test('record uses default actor when initialized', () => {
  const ab = new AuditBuffer({ capacity: 1024, defaultActor: { type: 'service', name: 'svc', id: 'n1' } })
  ab.record({ type: 'T', action: 'A', target: 't', metadata: {} })
  expect(ab.queue[0].event.actor).toEqual({ type: 'service', name: 'svc', id: 'n1' })
})

test('record requires actor when not initialized', () => {
  const ab = new AuditBuffer({ capacity: 1024 })
  expect(() => ab.record({ type: 'T', action: 'A', target: 't', metadata: {} })).toThrow()
  ab.record({ type: 'T', action: 'A', target: 't', metadata: {}, actor: { type: 'u', name: 'n', id: 'i' } })
  expect(ab.stats().entry_count).toBe(1)
})

test('clear resets buffer', () => {
  const ab = new AuditBuffer({ capacity: 1024, defaultActor: { type: 'service', name: 'svc', id: 'n1' } })
  ab.record({ type: 'T', action: 'A', target: 't', metadata: {} })
  ab.clear()
  expect(ab.stats().entry_count).toBe(0)
})

test('flush empty returns success', async () => {
  const ab = new AuditBuffer({ capacity: 1024, defaultActor: { type: 'service', name: 'svc', id: 'n1' } })
  const r = await ab.flush()
  expect(r).toEqual({ success: true, flushed: 0 })
})

test('flush dispatches via fetch and succeeds', async () => {
  const server = Bun.serve({ port: 0, fetch: async (req) => new Response('ok', { status: 200 }) })
  const url = 'http://127.0.0.1:' + server.port + '/audit'
  const ab = new AuditBuffer({ capacity: 1024, defaultActor: { type: 'service', name: 'svc', id: 'n1' }, endpoint: url, proxyUrl: null })
  ab.record({ type: 'T', action: 'A', target: 't', metadata: {} })
  const r = await ab.flush()
  expect(r.success).toBe(true)
  expect(r.flushed).toBe(1)
  server.stop()
})
