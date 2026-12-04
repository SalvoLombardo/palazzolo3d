import { describe, expect, it } from 'vitest';

import { cameraActionForKey, type KeyInput } from './keyboard.ts';

const press = (key: string, modifiers: Partial<KeyInput> = {}): KeyInput => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...modifiers,
});

describe('cameraActionForKey', () => {
  it.each([
    ['ArrowLeft', 'left'],
    ['ArrowRight', 'right'],
    ['ArrowUp', 'up'],
    ['ArrowDown', 'down'],
  ])('%s orbits %s', (key, direction) => {
    expect(cameraActionForKey(press(key))).toEqual({ type: 'orbit', direction });
  });

  it.each([
    ['ArrowLeft', 'left'],
    ['ArrowRight', 'right'],
    ['ArrowUp', 'forward'],
    ['ArrowDown', 'backward'],
  ])('Shift + %s pans %s', (key, direction) => {
    expect(cameraActionForKey(press(key, { shiftKey: true }))).toEqual({ type: 'pan', direction });
  });

  it.each([
    ['w', 'forward'],
    ['A', 'left'],
    ['s', 'backward'],
    ['D', 'right'],
  ])('%s pans %s (case-insensitive, Caps Lock included)', (key, direction) => {
    expect(cameraActionForKey(press(key))).toEqual({ type: 'pan', direction });
  });

  it.each([
    ['+', 'in'],
    ['=', 'in'],
    ['-', 'out'],
    ['_', 'out'],
  ])('%s zooms %s', (key, direction) => {
    expect(cameraActionForKey(press(key, { shiftKey: key === '+' || key === '_' }))).toEqual({
      type: 'zoom',
      direction,
    });
  });

  it.each([
    ['ctrlKey', 'ArrowLeft'],
    ['metaKey', 'ArrowLeft'],
    ['altKey', 'ArrowLeft'],
    ['ctrlKey', '+'],
    ['metaKey', '-'],
  ] as const)('leaves browser shortcuts alone (%s + %s)', (modifier, key) => {
    expect(cameraActionForKey(press(key, { [modifier]: true }))).toBeUndefined();
  });

  it.each(['Tab', 'Enter', 'Escape', ' ', '?', 'x', 'constructor', 'toString'])(
    'ignores "%s"',
    (key) => {
      expect(cameraActionForKey(press(key))).toBeUndefined();
    },
  );
});
