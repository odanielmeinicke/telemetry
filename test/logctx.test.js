import { test, expect } from 'bun:test'
import { LogCtx } from '../src/logctx.js'

test('builder put and install', () => {
  const scope = LogCtx.builder().put('a', 1).install()
  expect(LogCtx.current().pairs.a).toBe(1)
  scope.uninstall()
})

test('runWith merges context', async () => {
  await LogCtx.runWith({ x: 5 }, async () => {
    expect(LogCtx.current().pairs.x).toBe(5)
  })
})

test('putAll adds entries', () => {
  const b = LogCtx.builder().putAll({ a: 1, b: 2 })
  expect(b.pairs).toEqual({ a: 1, b: 2 })
})
