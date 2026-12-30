import { describe, expect, it } from 'vitest'
import { canTransition, createFlow, STATES, statusCode, transition, TRANSITIONS, withValidity } from '../flow/machine.js'

function run(events, flow = createFlow()) {
  return events.reduce((current, event) => transition(current, event), flow)
}

const TO_ADJUST = ['start', 'shoot', 'located', 'entered']

describe('flow machine', () => {
  it('only points at known states', () => {
    expect(Object.keys(TRANSITIONS)).toEqual(STATES)
    for (const table of Object.values(TRANSITIONS)) {
      for (const next of Object.values(table)) expect(STATES).toContain(next)
    }
  })

  it('walks from home to the result', () => {
    const steps = [...TO_ADJUST, 'detect', 'detected', 'revealed']
    const seen = []
    steps.reduce((flow, event) => {
      const next = transition(flow, event)
      seen.push(next.state)
      return next
    }, createFlow())
    expect(seen).toEqual(['camera', 'locating', 'entering', 'adjust', 'detecting', 'revealing', 'result'])
  })

  it('ignores events that do not apply', () => {
    const flow = createFlow('entering')
    expect(transition(flow, 'detect')).toBe(flow)
    expect(transition(flow, 'drag')).toBe(flow)
    expect(transition(flow, 'rotate')).toBe(flow)
  })

  it.each([
    ['camera', 'home'],
    ['locating', 'camera'],
    ['entering', 'camera'],
    ['adjust', 'camera'],
    ['dragging', 'camera'],
    ['rotating', 'camera'],
    ['detecting', 'adjust'],
    ['revealing', 'adjust'],
    ['result', 'adjust'],
  ])('goes back from %s to %s', (from, to) => {
    expect(transition(createFlow(from), 'back').state).toBe(to)
  })

  it('returns to the camera when locating fails', () => {
    expect(run(['start', 'shoot', 'locateFailed']).state).toBe('camera')
  })

  it('refuses to detect with an invalid quad but still allows editing', () => {
    const flow = withValidity(run(TO_ADJUST), false)
    expect(canTransition(flow, 'detect')).toBe(false)
    expect(transition(flow, 'detect')).toBe(flow)
    expect(canTransition(flow, 'drag')).toBe(true)
    expect(canTransition(flow, 'rotate')).toBe(true)
    expect(statusCode(flow)).toBe('C.2')
  })

  it('records validity carried by an event', () => {
    const flow = transition(createFlow('locating'), 'located', { valid: false })
    expect(flow).toEqual({ state: 'entering', valid: false, retry: false })
  })

  it('keeps retry across dragging and rotating', () => {
    const failed = run([...TO_ADJUST, 'detect', 'detectFailed'])
    expect(failed).toEqual({ state: 'adjust', valid: true, retry: true })
    expect(statusCode(failed)).toBe('C.5')
    expect(run(['drag', 'release', 'rotate', 'rotated'], failed)).toEqual(failed)
  })

  it('clears retry after success or going back', () => {
    const failed = run([...TO_ADJUST, 'detect', 'detectFailed'])
    expect(run(['detect', 'detected'], failed).retry).toBe(false)
    expect(run(['detect', 'back'], failed)).toEqual(createFlow('adjust'))
    expect(run(['back'], failed)).toEqual(createFlow('camera'))
  })

  it('maps states to status.csv codes', () => {
    expect(statusCode(createFlow('home'))).toBe('A.2')
    expect(statusCode(createFlow('camera'))).toBe('B.1')
    expect(statusCode(createFlow('camera'), { cameraFailed: true })).toBe('B.2')
    expect(statusCode(createFlow('adjust'))).toBe('C.1')
    expect(statusCode(createFlow('dragging'))).toBe('C.3')
    expect(statusCode(createFlow('rotating'))).toBe('C.4')
    expect(statusCode(createFlow('detecting'))).toBe('D.1')
    expect(statusCode(createFlow('result'))).toBe('D.2')
  })
})
