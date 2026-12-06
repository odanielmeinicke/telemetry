import { test, expect } from 'bun:test'
import { Trinity } from '../src/index.js'

test('Trinity.trace runs callback and records exception', async () => {
  const ok = await Trinity.trace('op', async (span) => 7)
  expect(ok).toBe(7)
  let thrown = null
  try {
    await Trinity.trace('op2', async () => { throw new Error('boom') })
  } catch (e) {
    thrown = e
  }
  expect(thrown).not.toBeNull()
})
