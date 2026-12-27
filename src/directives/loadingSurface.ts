import { nextTick, type ObjectDirective } from 'vue'

// A single list can retire several skeleton cards in the same Vue patch.
const leaving = new WeakSet<HTMLElement>()
const selector = '.loading-placeholder'
const visible = (node: Element): node is HTMLElement =>
  node instanceof HTMLElement &&
  !node.matches('.sr-only, [hidden], [role="alert"], [aria-busy="true"]') &&
  node.offsetWidth > 1 &&
  node.offsetHeight > 1 &&
  node.getBoundingClientRect().top < innerHeight

function reveal(nodes: HTMLElement[]) {
  // Descend past list wrappers, but never animate the page shell or any persistent controls.
  for (let i = 0; i < 4 && nodes.length === 1; i++) {
    const root = nodes[0]
    if (root.matches('button, a, input, [role="button"], [data-reveal-parts], [data-critical]')) break
    const children = Array.from(root.children).slice(0, 32).filter(visible)
    if (!children.length) break
    nodes = children
  }
  const blocks = nodes.flatMap((node) => {
    const y = node.getBoundingClientRect().top
    if (node.matches('[data-critical]')) return [{ node, y }]
    if (node.hasAttribute('data-reveal-parts')) {
      return Array.from(node.children)
        .filter(visible)
        .map((part, index) => ({ node: part, y: y + index * 6 }))
    }
    if (node.matches('article, .tile-card, .category-card, .photo-card')) {
      const parts = Array.from(node.children).filter(visible)
      if (parts.length > 1) return parts.map((part) => ({ node: part, y: part.getBoundingClientRect().top }))
    }
    return [{ node, y }]
  })
  const ordered = blocks.sort((a, b) => a.y - b.y)
  let step = -1,
    last = -Infinity
  for (const { node, y } of ordered) {
    if (y > last + 4) {
      last = y
      step++
    }
    if (
      step > 6 ||
      node.querySelector('.sample-panel') ||
      node.matches('dialog, [role="dialog"]') ||
      getComputedStyle(node).position === 'fixed'
    )
      continue
    if (node.closest('[data-critical]') || node.querySelector('[data-critical]')) {
      node.animate(
        [
          { opacity: 0.65, translate: '0 4px' },
          { opacity: 1, translate: '0 0' },
        ],
        { duration: 180, delay: Math.min(step, 3) * 35, easing: 'ease-out', fill: 'backwards' },
      )
      continue
    }
    node.animate(
      [
        { opacity: 0, translate: '0 8px', filter: 'blur(4px)' },
        { opacity: 1, translate: '0 0', filter: 'blur(0)' },
      ],
      { duration: 320, delay: step * 60, easing: 'cubic-bezier(.2,.65,.25,1)', fill: 'backwards' },
    )
  }
}

// Capture shapes relative to each surface, never relative to the viewport.
function snapshot(root: Element) {
  const bounds = root.getBoundingClientRect()
  if (!bounds.width || !bounds.height || bounds.top >= innerHeight || bounds.bottom <= 0) return
  const layer = document.createElement('div')
  layer.ariaHidden = 'true'
  layer.className = 'loading-fade'
  layer.inert = true
  const bars = root.matches(selector) ? [root] : root.querySelectorAll(selector)
  for (const bar of bars) {
    const { left, top, width, height, bottom } = bar.getBoundingClientRect()
    if (!width || !height || top >= innerHeight || bottom <= 0) continue
    const { backgroundColor, borderRadius, opacity } = getComputedStyle(bar)
    const shape = document.createElement('i')
    Object.assign(shape.style, {
      position: 'absolute',
      left: left - bounds.left + 'px',
      top: top - bounds.top + 'px',
      width: width + 'px',
      height: height + 'px',
      backgroundColor,
      borderRadius,
      opacity,
    })
    layer.append(shape)
  }
  if (layer.childElementCount) return { root, bounds, layer }
}

function matchesFrame(a: DOMRect, b: DOMRect) {
  return (
    Math.abs(a.left - b.left) < 1 &&
    Math.abs(a.top - b.top) < 1 &&
    Math.abs(a.width - b.width) < 1 &&
    Math.abs(a.height - b.height) < 1
  )
}

export const vLoadingSurface: ObjectDirective<HTMLElement> = {
  mounted(el) {
    el.dataset.loadingSurface = ''
  },
  beforeUnmount(el, { modifiers }) {
    const host = el.parentElement
    if (
      // Phone panels often resolve in stages. Never translate their controls or
      // overlay a second skeleton. Only fixed-frame gallery cards crossfade.
      (!modifiers.gallery && window.matchMedia('(max-width: 767px)').matches) ||
      !host ||
      leaving.has(host) ||
      !el.isConnected ||
      !el.animate ||
      document.hidden ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    leaving.add(host)
    const siblings = Array.from(host.children)
    const frames = siblings
      .filter((node) => node.hasAttribute('data-loading-surface'))
      .map(snapshot)
      .filter((frame) => frame !== undefined)
    void nextTick(() => {
      leaving.delete(host)
      if (!host.isConnected || !frames.length) return
      const existing = new Set(siblings)
      const added = Array.from(host.children)
        .filter((node) => !existing.has(node) && !node.hasAttribute('data-loading-surface'))
        .slice(0, 32)
        .filter(visible)
      if (!added.length) return

      // Match before reveal translates the content. Shorter, moved or missing
      // replacements must not leave bars over the next panel or fixed controls.
      const targets = added
        .filter(
          (node) => node.matches('div, article, section') && !node.matches(selector) && !node.querySelector(selector),
        )
        .map((node) => ({
          node,
          bounds: node.getBoundingClientRect(),
          anchor: getComputedStyle(node).position === 'static',
          left: node.clientLeft,
          top: node.clientTop,
        }))
      reveal(added)
      for (const frame of frames) {
        if (frame.root.parentElement === host) continue
        const target = targets.find(({ bounds }) => matchesFrame(bounds, frame.bounds))
        if (!target) continue
        const { node, anchor, left, top } = target
        const { layer } = frame
        if (anchor) node.dataset.loadingAnchor = ''
        // An absolute layer starts at the padding edge, DOMRects at the border edge.
        layer.style.translate = `${-left}px ${-top}px`
        node.append(layer)
        const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 290, easing: 'ease-out' })
        fade.onfinish = fade.oncancel = () => {
          layer.remove()
          if (anchor) delete node.dataset.loadingAnchor
        }
      }
    })
  },
}
