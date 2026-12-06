import { test, expect } from 'bun:test'
import { CircularLogBuffer } from '../src/buffer.js'

test('push and shift round-trips', () => {
  const buf = new CircularLogBuffer(256)
  buf.push('first')
  buf.push({ a: 2 })
  expect(buf.shift()).toBe('first')
  expect(buf.shift()).toBe(JSON.stringify({ a: 2 }))
  expect(buf.shift()).toBeNull()
})

test('evicts oldest when full', () => {
  const buf = new CircularLogBuffer(64)
  for (let i = 0; i < 20; i++) buf.push('entry-' + i)
  const stats = buf.stats()
  expect(stats.entry_count).toBeGreaterThan(0)
  expect(stats.used_bytes).toBeLessThanOrEqual(64)
})

test('clear resets state', () => {
  const buf = new CircularLogBuffer(128)
  buf.push('x')
  buf.clear()
  expect(buf.stats().entry_count).toBe(0)
  expect(buf.shift()).toBeNull()
})

test('drain invokes callback', () => {
  const buf = new CircularLogBuffer(128)
  buf.push('a')
  buf.push('b')
  const seen = []
  const n = buf.drain((e) => seen.push(e))
  expect(n).toBe(2)
  expect(seen).toEqual(['a', 'b'])
})

test('invalid capacity throws', () => {
  expect(() => new CircularLogBuffer(0)).toThrow()
  expect(() => new CircularLogBuffer(-1)).toThrow()
})
