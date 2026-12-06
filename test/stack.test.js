import { test, expect } from 'bun:test'
import { Stack } from '../src/stack.js'

test('runWith and current', () => {
  const before = Stack.current().length
  Stack.runWith('op', () => {
    expect(Stack.current().length).toBe(before + 1)
    expect(Stack.current()[before].name).toBe('op')
  })
  expect(Stack.current().length).toBe(before)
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
  Stack.runWith('a', () => {})
  Stack.resetCounter()
  Stack.runWith('b', () => {
    expect(Stack.current()[Stack.current().length - 1].id).toBe(1)
  })
})