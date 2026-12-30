import { describe, expect, it } from 'vitest'
import { usePressDarken } from '../ui/press.js'

describe('press darken', () => {
  it('clears the pressed state when the pointer leaves the button', () => {
    const press = usePressDarken()
    const button = document.createElement('button')
    button.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: 40,
      bottom: 40,
    })

    press.onPointerDown({ pointerType: 'touch', button: 0 })
    expect(press.pressed.value).toBe(true)

    press.onPointerMove({
      currentTarget: button,
      clientX: 80,
      clientY: 20,
    })
    expect(press.pressed.value).toBe(false)
  })
})
