import { useLayoutEffect, type RefObject } from 'react'

// On narrow windows the conversation details sit below the thread. Measure
// only the controls above it, including wrapped toolbars and optional banners.
// A streamed answer or scrolling the page must not change the thread height.
export function useChatViewport(root: RefObject<HTMLDivElement | null>, narrow: boolean) {
  useLayoutEffect(() => {
    const conversation = root.current
    const content = conversation?.parentElement
    const shell = content?.parentElement
    if (!narrow || !conversation || !content || !shell) return

    const place = () => {
      const top = Math.ceil(conversation.getBoundingClientRect().top + window.scrollY)
      const value = Math.max(0, top) + 'px'
      if (conversation.style.getPropertyValue('--thread-top') !== value)
        conversation.style.setProperty('--thread-top', value)
    }
    const sizes = new ResizeObserver(place)
    const observe = () => {
      sizes.disconnect()
      for (const node of [content, conversation]) {
        for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling)
          sizes.observe(sibling)
      }
      place()
    }
    const controls = new MutationObserver(observe)
    controls.observe(content, {childList:true})
    controls.observe(shell, {childList:true})
    window.addEventListener('resize', place)
    observe()
    return () => {
      window.removeEventListener('resize', place)
      sizes.disconnect()
      controls.disconnect()
      conversation.style.removeProperty('--thread-top')
    }
  }, [root, narrow])
}
