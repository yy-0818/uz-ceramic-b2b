<script setup lang="ts">
import Select from '@/components/ui/Select.vue'
import { onDeskRefresh } from '@/composables/useDeskRefresh'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, BellRing, ChevronDown, ChevronRight, RefreshCw } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useI18n } from '@/lib/i18n'
import { supabase } from '@/lib/supabase'
import {
  reasons,
  useExceptionWords,
  type ExceptionList,
  type ExceptionRow,
  type ExceptionScope,
} from '@/lib/orderExceptions'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import Dialog from '@/components/ui/Dialog.vue'

const props = defineProps<{ tick: number }>()
const { appUser } = useAuth()
const { t, locale } = useI18n()
const word = useExceptionWords()
const scopes: ExceptionScope[] = ['all', 'mine', 'open']
const expanded = ref(false)
const scope = ref<ExceptionScope>('all')
const reason = ref('')
const page = ref(0)
const result = ref<ExceptionList>()
const loading = ref(false)
const failed = ref(false)
const saving = ref(false)
const editing = ref<ExceptionRow>()
const recipient = ref('')
const feedback = ref<'changed' | 'done' | 'failed'>()
const pages = computed(() => Math.ceil((result.value?.total ?? 0) / 8))
const readers = supabase as unknown as {
  rpc(
    name: 'workspace_exceptions',
    params: { p_scope: ExceptionScope; p_reason: string; p_page: number; p_summary: boolean },
  ): PromiseLike<{ data: ExceptionList | null; error: unknown }>
  rpc(
    name: 'assign_order_exception',
    params: { p_order: string; p_issue: string; p_version: number; p_assignee: string },
  ): PromiseLike<{ error: { message: string } | null }>
}
let requestId = 0
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  requestId++
})

const mobile = onDeskRefresh(
  async () => {
    if (saving.value || editing.value) return false
    await load()
    return !failed.value && !loading.value
  },
  { panel: 'exceptions', ready: () => !!result.value && !failed.value && !loading.value },
)

async function load() {
  if (saving.value || disposed) return
  const id = ++requestId
  loading.value = true
  try {
    const { data, error } = await readers.rpc('workspace_exceptions', {
      p_scope: scope.value,
      p_reason: reason.value,
      p_page: page.value,
      p_summary: !expanded.value,
    })
    if (id !== requestId) return
    if (error || !data || !Number.isInteger(data.count) || !Array.isArray(data.rows) || !Array.isArray(data.staff))
      throw Error()
    result.value = data
    failed.value = false
    if (page.value && page.value >= pages.value) page.value = Math.max(0, pages.value - 1)
  } catch {
    if (id === requestId) {
      failed.value = true
      result.value = undefined
      editing.value = undefined
    }
  } finally {
    if (id === requestId) loading.value = false
  }
}

watch(
  [scope, reason],
  () => {
    page.value = 0
    feedback.value = undefined
  },
  { flush: 'sync' },
)
watch(
  [expanded, scope, reason, page],
  () => {
    if (result.value) result.value.rows = []
    void load()
  },
  { immediate: true },
)
watch(
  () => props.tick,
  () => {
    if (!editing.value) void load()
  },
)

function transfer(row: ExceptionRow) {
  editing.value = row
  recipient.value = ''
  feedback.value = undefined
}
async function assign(row: ExceptionRow, owner?: string) {
  if (!owner || loading.value || saving.value) return
  saving.value = true
  feedback.value = undefined
  try {
    const { error } = await readers.rpc('assign_order_exception', {
      p_order: row.id,
      p_issue: row.issue,
      p_version: row.version,
      p_assignee: owner,
    })
    feedback.value = error ? (error.message.includes('EXCEPTION_CHANGED') ? 'changed' : 'failed') : 'done'
  } catch {
    feedback.value = 'failed'
  } finally {
    saving.value = false
    editing.value = undefined
    await load()
  }
}
</script>

<template>
  <Card class="exceptions overflow-hidden text-sm" :aria-busy="loading || saving">
    <div class="flex items-center gap-1 px-3">
      <button
        class="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 text-left"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <BellRing
          class="size-4 shrink-0"
          :class="result?.count ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'"
        />
        <span class="font-semibold">{{ word('title') }}</span>
        <strong
          class="shrink-0 whitespace-nowrap rounded-full px-2 text-xs tabular-nums"
          :class="result?.count ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-muted'"
        >
          {{ result?.count ?? '—' }}
        </strong>
        <span v-if="result?.mine" class="ml-auto text-xs font-medium text-primary">
          {{ word('mine') }} · {{ result.mine }}
        </span>
        <ChevronDown
          class="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform max-md:mr-2"
          :class="{ 'rotate-180': expanded, 'ml-auto': !result?.mine }"
        />
      </button>
      <span v-if="failed && !mobile" role="alert" class="max-w-[44%] text-xs text-destructive">
        {{ word('error') }}
      </span>
      <Button
        v-if="!mobile && (expanded || failed)"
        size="icon"
        variant="ghost"
        :aria-label="t('common.refresh') + ' · ' + word('title')"
        :disabled="loading || saving"
        @click="load"
      >
        <RefreshCw class="size-4" :class="{ 'animate-spin': loading }" />
      </Button>
    </div>
    <p v-if="failed && mobile" role="alert" class="px-4 pb-3 text-sm text-destructive">
      {{ word('error') }}
      <span class="text-xs text-muted-foreground">· {{ t('desk.pullRefresh.pull') }}</span>
    </p>
    <template v-if="expanded && result">
      <p class="px-4 pb-2 text-xs text-muted-foreground">{{ word('note') }}</p>
      <div class="flex flex-wrap items-center gap-1 px-3 pb-2">
        <Button
          v-for="option in scopes"
          :key="option"
          size="sm"
          :variant="scope === option ? 'secondary' : 'ghost'"
          :aria-pressed="scope === option"
          :disabled="saving"
          @click="scope = option"
        >
          {{ word(option) }} · {{ option === 'all' ? result.count : result[option] }}
        </Button>
        <Select
          v-model="reason"
          :disabled="saving"
          class="max-w-full px-3 max-sm:w-full sm:ml-auto"
          :aria-label="word('reason')"
          :options="[{ value: '', label: word('reason') }, ...reasons.map((value) => ({ value, label: word(value) }))]"
        />
      </div>
      <p
        v-if="feedback"
        :role="feedback === 'done' ? 'status' : 'alert'"
        class="px-4 pb-2"
        :class="feedback === 'done' ? 'text-primary' : 'text-destructive'"
      >
        {{ feedback === 'failed' ? t('feedback.failed') : word(feedback) }}
      </p>
      <p v-if="!result.rows.length" class="border-t p-4 text-muted-foreground" role="status">
        {{ t(loading ? 'common.loading' : result.count ? 'desk.noMatch' : 'desk.doneTasks') }}
      </p>
      <article v-for="row in result.rows" :key="row.id" class="border-t px-4 py-3">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
          <RouterLink :to="'/orders/' + row.id" class="min-w-0 flex-1 basis-52 py-1 hover:underline">
            <span class="inline-flex items-center gap-1 font-semibold text-primary">
              {{ row.order_no }}
              <ChevronRight class="size-4" />
            </span>
            <span class="block text-xs text-muted-foreground">{{ row.customer }}</span>
          </RouterLink>
          <div class="min-w-0 flex-1 basis-44">
            <span class="font-medium text-amber-800 dark:text-amber-300">{{ word(row.reason) }}</span>
            <span v-if="row.hours != null" class="block text-xs text-muted-foreground">
              {{
                word(row.reason === 'rejected' || row.reason === 'void' ? 'reported' : 'elapsed').replace(
                  '{n}',
                  String(Math.max(0, row.hours)),
                )
              }}
            </span>
          </div>
          <div class="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-2">
            <span class="mr-auto text-xs">
              {{ row.owner_name ? word('owner') + ' · ' + row.owner_name : word('open') }}
            </span>
            <Button v-if="!row.owner_id" size="sm" :disabled="loading || saving" @click="assign(row, appUser?.id)">
              {{ word('claim') }}
            </Button>
            <Button
              v-if="(row.owner_id === appUser?.id || result.manager) && result.staff.length > 1"
              size="sm"
              variant="outline"
              :disabled="loading || saving"
              @click="transfer(row)"
            >
              {{ word(row.owner_id ? 'transfer' : 'allocate') }}
            </Button>
          </div>
        </div>
        <details v-if="row.history.length" class="mt-1 text-xs text-muted-foreground">
          <summary class="cursor-pointer py-1">{{ word('recent') }}</summary>
          <p v-for="entry in row.history" :key="entry.id" class="py-1">
            {{ new Date(entry.assigned_at).toLocaleString(locale) }} · {{ entry.actor || '—' }} →
            {{ entry.assignee || '—' }}
          </p>
        </details>
      </article>
      <div v-if="pages > 1" class="flex items-center justify-center gap-3 border-t py-2">
        <Button
          size="icon"
          variant="outline"
          :aria-label="t('inventory.prev')"
          :disabled="!page || loading || saving"
          @click="page--"
        >
          <ArrowLeft class="size-4" />
        </Button>
        <span>{{ page + 1 }} / {{ pages }}</span>
        <Button
          size="icon"
          variant="outline"
          :aria-label="t('inventory.next')"
          :disabled="page + 1 >= pages || loading || saving"
          @click="page++"
        >
          <ArrowRight class="size-4" />
        </Button>
      </div>
    </template>
    <Dialog
      v-if="editing && result"
      :open="true"
      :busy="saving"
      :title="word(editing.owner_id ? 'transfer' : 'allocate') + ' · ' + editing.order_no"
      :description="word(editing.reason)"
      @update:open="editing = undefined"
    >
      <Select
        v-model="recipient"
        class="w-full"
        :aria-label="word('owner')"
        :disabled="saving"
        :placeholder="word('owner')"
        :options="
          result.staff
            .filter((person) => person.id !== editing?.owner_id)
            .map((person) => ({ value: person.id, label: person.name }))
        "
      />
      <div class="dialog-actions">
        <Button variant="outline" :disabled="saving" @click="editing = undefined">{{ t('common.cancel') }}</Button>
        <Button :loading="saving" :disabled="!recipient" @click="assign(editing, recipient)">
          {{ word(editing.owner_id ? 'transfer' : 'allocate') }}
        </Button>
      </div>
    </Dialog>
  </Card>
</template>
