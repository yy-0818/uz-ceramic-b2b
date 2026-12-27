import { defineAsyncComponent, defineComponent, h, type Component } from 'vue'
import { useI18n } from '@/lib/i18n'
import DataLoading from './DataLoading.vue'

const SectionError = defineComponent({
  inheritAttrs: false,
  setup() {
    const { t } = useI18n()
    return () =>
      h('div', { role: 'alert', class: 'p-3 text-sm text-muted-foreground' }, [
        t('common.sectionError'),
        h(
          'button',
          { type: 'button', class: 'min-h-11 px-3 font-medium text-primary', onClick: () => location.reload() },
          t('common.reloadPage'),
        ),
      ])
  },
})

// For lazy page content only. After mount never reload automatically over a draft.
export function pageSection<T extends Component>(
  loader: () => Promise<{ default: T }>,
  loading: Component = DataLoading,
) {
  return defineAsyncComponent<T>({
    loader,
    loadingComponent: loading,
    delay: 0,
    timeout: 15000,
    errorComponent: SectionError,
  })
}
