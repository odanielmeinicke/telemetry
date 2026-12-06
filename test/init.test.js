import { test, expect } from 'bun:test'
import { init, getLogger } from '../src/init.js'

test('init standalone returns shutdown', async () => {
  const handle = await init({ serviceName: 'svc', nodeId: 'n1', module: 'm', proxyUrl: 'http://127.0.0.1:9' })
  expect(typeof handle.shutdown).toBe('function')
  const logger = getLogger()
  expect(logger.serviceName).toBe('svc')
  await handle.shutdown()
})
