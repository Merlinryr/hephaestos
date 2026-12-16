import { expect, it } from 'vitest'
import { Scene } from './scene'

function at(x: number) {
  return {
    pos: [x, 0, 0] as [number, number, number],
    scale: 1,
    rot: [0, 0, 0, 1] as [number, number, number, number],
  }
}

it('a group and an open begin/end span are one undo step each', () => {
  const s = new Scene()
  const hs = s.group(() => [0, 1, 2].map(x => s.spawn({
    transform: at(x),
  })))
  s.begin()
  for (let x = 1; x <= 5; x++) s.setTransform(hs[2]!, at(10 + x))
  s.end()
  expect(s.undo()).toBe(true)
  expect(hs.map(h => s.valid(h))).toEqual([true, true, true])
  expect(s.get(hs[2]!)!.transform.pos[0]).toBe(2)
  expect(s.undo()).toBe(true)
  expect(hs.map(h => s.valid(h))).toEqual([false, false, false])
  expect(s.redo()).toBe(true)
  expect(s.get(hs[2]!)!.transform.pos[0]).toBe(2)
})
