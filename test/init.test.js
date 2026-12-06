import { test, expect } from 'bun:test'
import { init, getLogger } from '../src/init.js'

test('init standalone returns shutdown', async () => {
  const handle = await init({ serviceName: 'svc' })
  expect(typeof handle.shutdown).toBe('function')
  const logger = getLogger()
  expect(logger.serviceName).toBe('svc')
  await handle.shutdown()
})

test('init rejects a non-object resourceAttributes', async () => {
  expect(init({ serviceName: 'svc', resourceAttributes: 'x' })).rejects.toThrow()
})

test('init requires serviceName', async () => {
  expect(init({})).rejects.toThrow()
})
