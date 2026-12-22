export function isBallDetecting(phase) {
  return phase === 'working' || phase === 'finishing' || phase === 'collapsing'
}

export function resolveBackAction({ phase, photo, handoff }) {
  if (isBallDetecting(phase)) {
    return { type: 'cancel-detect', closeResult: !!handoff }
  }
  if (phase === 'live' || photo) return { type: 'leave' }
  return { type: 'retake' }
}
