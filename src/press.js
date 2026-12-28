import { ref } from 'vue'

export function usePressDarken(isDisabled = () => false) {
  const pressed = ref(false)

  function onPointerDown(event) {
    if (isDisabled()) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    pressed.value = true
  }

  function onPointerMove(event) {
    if (!pressed.value) return
    const rect = event.currentTarget.getBoundingClientRect()
    const inside = event.clientX >= rect.left
      && event.clientX <= rect.right
      && event.clientY >= rect.top
      && event.clientY <= rect.bottom
    if (!inside) pressed.value = false
  }

  function clearPress() {
    pressed.value = false
  }

  return { pressed, onPointerDown, onPointerMove, clearPress }
}
