import { test, expect } from 'bun:test'
import { LogCtx } from '../src/logctx.js'

test('runWith merges context', async () => {
  await LogCtx.runWith({ x: 5 }, async () => {
    expect(LogCtx.current().pairs.x).toBe(5)
  })
})

test('putAll adds entries', () => {
  const b = LogCtx.builder().putAll({ a: 1, b: 2 })
  expect(b.pairs).toEqual({ a: 1, b: 2 })
})
