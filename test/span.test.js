import { test, expect } from 'bun:test'
import { Span } from '../src/span.js'
import { SpanType } from '../src/constants.js'

test('Span.start validates name and type', () => {
  expect(() => Span.start('', SpanType.INTERNAL)).toThrow()
  expect(() => Span.start('name', 'BOGUS')).toThrow()
  const s = Span.start('svc.op', SpanType.INTERNAL)
  expect(s.name).toBe('svc.op')
  s.end()
})

test('Span.Inner ends once', () => {
  const s = Span.start('svc.op', SpanType.SERVER)
  s.end()
  s.end()
  expect(s.ended).toBe(true)
})

test('setAttribute and recordException do not throw without provider', () => {
  const s = Span.start('svc.op', SpanType.CLIENT)
  s.setAttribute('k', 'v')
  s.setAttributes({ a: 1 })
  s.recordException(new Error('boom'))
  s.dispose()
})
