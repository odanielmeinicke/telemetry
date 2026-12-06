import { test, expect } from 'bun:test'
import { initEdge, Trinity } from '../src/index.js'

test('Trinity.trace runs callback and records exception', async () => {
  initEdge({ serviceName: 'svc', nodeId: 'n1', module: 'm' })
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
