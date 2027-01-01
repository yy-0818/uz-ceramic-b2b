import type { Component, InjectionKey, Ref } from 'vue'
import type { MobileNav } from './mobileNav'
export const deskKey: InjectionKey<{
  items: Readonly<Ref<{ name: string; to: string; icon: Component }[]>>
  mobileDefaults: Readonly<Ref<string[]>>
  mobile: Readonly<Ref<MobileNav>>
  name: Readonly<Ref<string>>
  unread: Readonly<Ref<number>>
}> = Symbol('workspace')
