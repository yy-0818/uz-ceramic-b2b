import type { InjectionKey, Ref } from 'vue'

// Only the model resolved by the visible catalog, scoped to the current layout.
export const catalogContext: InjectionKey<Ref<{ owner: string; model: string; path: string } | null>> =
  Symbol('catalogContext')

export const showroomChatDock: InjectionKey<Ref<HTMLElement | null>> = Symbol('showroomChatDock')
