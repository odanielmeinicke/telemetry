import { test, expect } from 'bun:test'
import { Stack } from '../src/stack.js'

test('push and current', () => {
  const scope = Stack.push('op')
  expect(Stack.current().length).toBe(1)
  expect(Stack.current()[0].name).toBe('op')
  scope.pop()
  expect(Stack.current().length).toBe(0)
})

test('runWith restores', async () => {
  const before = Stack.current().length
  await Stack.runWith('inner', async () => {
    expect(Stack.current().length).toBe(before + 1)
  })
  expect(Stack.current().length).toBe(before)
})

test('resetCounter', () => {
  Stack.resetCounter()
  Stack.push('a').pop()
  Stack.resetCounter()
  const s = Stack.push('b')
  expect(Stack.current()[0].id).toBe(1)
  s.pop()
})
