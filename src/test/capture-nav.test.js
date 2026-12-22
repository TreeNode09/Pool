import { describe, expect, it } from 'vitest'
import { resolveBackAction } from '../capture-nav.js'

describe('resolveBackAction', () => {
  it('leaves the live camera for the home page', () => {
    expect(resolveBackAction({ phase: 'live', photo: false, handoff: false })).toEqual({ type: 'leave' })
  })

  it('returns a camera review or table search to the live camera', () => {
    expect(resolveBackAction({ phase: 'review', photo: false, handoff: false })).toEqual({ type: 'retake' })
    expect(resolveBackAction({ phase: 'finding', photo: false, handoff: false })).toEqual({ type: 'retake' })
    expect(resolveBackAction({ phase: 'failed', photo: false, handoff: false })).toEqual({ type: 'retake' })
  })

  it('leaves an album review or table search for the home page', () => {
    expect(resolveBackAction({ phase: 'review', photo: true, handoff: false })).toEqual({ type: 'leave' })
    expect(resolveBackAction({ phase: 'finding', photo: true, handoff: false })).toEqual({ type: 'leave' })
    expect(resolveBackAction({ phase: 'failed', photo: true, handoff: false })).toEqual({ type: 'leave' })
  })

  it('cancels ball detection back to the confirm page for camera and album', () => {
    for (const phase of ['working', 'finishing', 'collapsing']) {
      expect(resolveBackAction({ phase, photo: false, handoff: false })).toEqual({
        type: 'cancel-detect',
        closeResult: false,
      })
      expect(resolveBackAction({ phase, photo: true, handoff: false })).toEqual({
        type: 'cancel-detect',
        closeResult: false,
      })
    }
  })

  it('closes the result page when ball detection is interrupted after the handoff', () => {
    for (const phase of ['working', 'finishing', 'collapsing']) {
      expect(resolveBackAction({ phase, photo: true, handoff: true })).toEqual({
        type: 'cancel-detect',
        closeResult: true,
      })
    }
  })
})
