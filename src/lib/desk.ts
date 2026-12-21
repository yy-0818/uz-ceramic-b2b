import type { Component, InjectionKey, Ref } from 'vue'
export const deskKey: InjectionKey<{
  items: Readonly<Ref<{ name: string; to: string; icon: Component }[]>>
  name: Readonly<Ref<string>>
  unread: Readonly<Ref<number>>
}> = Symbol('workspace')
