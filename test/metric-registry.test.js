import { test, expect } from 'bun:test'
import { MetricRegistry } from '../src/metric-registry.js'

test('counter dedup and inc', () => {
  const c1 = MetricRegistry.counter('c', 'desc', '1')
  const c2 = MetricRegistry.counter('c', 'desc', '1')
  expect(c1).toBe(c2)
  c1.inc()
  c1.add(2)
})

test('gauge set', () => {
  const g = MetricRegistry.gauge('g', 'desc', '1')
  g.set(5)
})

test('histogram record', () => {
  const h = MetricRegistry.histogram('h', 'desc', 'ms')
  h.record(10)
})

test('different params throw', () => {
  MetricRegistry.counter('c2', 'desc', '1')
  expect(() => MetricRegistry.counter('c2', 'other', '1')).toThrow()
})
