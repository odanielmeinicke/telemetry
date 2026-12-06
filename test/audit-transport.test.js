import { test, expect, afterEach } from 'bun:test'
import { AuditBuffer } from '../src/audit.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

test('dispatch sends the node key without setting content-length', async () => {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response('{"success":true,"data":{"ingested":1,"discarded":0}}', { status: 200 })
  }

  const buffer = new AuditBuffer()
  buffer.init({
    endpoint: 'https://edge.test/audit',
    headers: { Authorization: 'NodeKey secret-node-key' },
    autoStartTimer: false
  })
  buffer.record({
    type: 'NODE_EVENT',
    action: 'node_registered',
    target: 'nod.3FCOFEpWeAqPXHyts4KjfXKQidV',
    metadata: { region: 'sa-east-1' },
    actor: { type: 'node', name: 'checkout-01', id: 'nod.3FCOFEpWeAqPXHyts4KjfXKQidV' }
  })

  const result = await buffer.flush()

  expect(result).toEqual({ success: true, flushed: 1 })
  expect(calls.length).toBe(1)
  expect(calls[0].url).toBe('https://edge.test/audit')
  expect(calls[0].init.headers.Authorization).toBe('NodeKey secret-node-key')
  expect(calls[0].init.headers['Content-Type']).toBe('application/json; charset=utf-8')
  expect(Object.keys(calls[0].init.headers)).not.toContain('Content-Length')

  const body = JSON.parse(new TextDecoder().decode(calls[0].init.body))
  expect(body.events[0].type).toBe('NODE_EVENT')
  expect(Number.isInteger(body.events[0].timestamp)).toBe(true)
})

test('headers must be an object when provided', () => {
  expect(() => new AuditBuffer({ headers: 'nope' })).toThrow(TypeError)
})
