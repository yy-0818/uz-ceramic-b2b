import { translate as msgText } from '@/lib/i18n'
/** Stage files locally. Persist each file independently after the order commits. */
import { ref, computed, getCurrentScope, onScopeDispose } from 'vue'
import { supabase } from '@/lib/supabase'

const BUCKET = 'order-attachments'
const MAX_SIZE = 5 * 1024 * 1024 // 5 MB (与 bucket file_size_limit 一致)
export const MAX_ATTACHMENTS = 5
const ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic']
/** 浏览器 <img> 实际能渲染的格式. heic 不在其中 — 大多数浏览器不支持. */
const BROWSER_RENDERABLE = new Set(['image/jpeg', 'image/png', 'image/webp'])

export interface PendingAttachment {
  id: string
  linked?: boolean
  /** 原始 File 引用. 上传时读这个. */
  file: File
  /** 本地预览 object URL (life-cycle: items 数组期间有效, reset/remove 时 revoke). */
  local_url: string
  mime: string
  size_bytes: number
  caption?: string
  /**
   * 上传后的 storage path. 选图阶段为空; 提交订单成功后回填.
   * 提交失败 / 上传失败时保持空.
   */
  storage_path: string
}

/** 给外部用的"已成功上传"视图 (attachToOrder 调用). */
export interface UploadedAttachment {
  id?: string
  storage_path: string
  mime: string
  size_bytes: number
  caption?: string
  /** revoke 用 — 提交后也可保留 local_url, 但通常提交后会 reset() */
  local_url: string
}

export interface UploadOptions {
  accountId: string
  orderId: string
  caption?: string
  onProgress?: (percent: number) => void
}

export interface AttachToOrderParams {
  orderId: string
  accountId: string
  uploadedBy?: string | null
}

/**
 * 检测 file 是否是浏览器能渲染的格式. 他格式 (heic) 允许上传但不预览.
 */
export function isBrowserRenderable(mime: string): boolean {
  return BROWSER_RENDERABLE.has(mime)
}

/**
 * 选图阶段 (不上传):
 * 校验 + 创建本地预览. 失败抛 Error, 由调用方 toast.
 */
export function validateAttachment(file: File): void {
  if (!ALLOWED_MIMES.includes(file.type)) {
    throw new Error(
      `${msgText('clientErrors.imageFormat')}: ${file.type || msgText('interfaceText.format')} (JPG / PNG / WebP / HEIC)`,
    )
  }
  if (file.size > MAX_SIZE) {
    throw new Error(`${msgText('clientErrors.size')}: ${(file.size / 1024 / 1024).toFixed(1)} MB`)
  }
}

/**
 * 上传一张图片到 storage (按最终 order_id 路径), 返回 metadata + 新 local_url (revoke 用).
 * 上传失败抛 Error, 由调用方保留文件以便重试.
 */
export async function uploadOrderAttachment(file: File, options: UploadOptions): Promise<UploadedAttachment> {
  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const uuid =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  // 路径第一段必须是 account_id 以满足 storage RLS policy
  // (order_attachments_insert_customer 要求 foldername(name)[1] = current_account_id())
  // 第二段用最终 order_id, 不再用 pending/
  const path = `${options.accountId}/${options.orderId}/${uuid}.${ext}`

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: '3600' })
  if (error) throw error
  options.onProgress?.(100)

  return {
    storage_path: path,
    mime: file.type,
    size_bytes: file.size,
    caption: options.caption,
    local_url: '', // 已经在调用方持有的本地 preview URL
  }
}

/**
 * 把 uploaded attachments 绑定到已创建的订单 (一行一个).
 * 批量 insert, 部分失败抛错 (全部不写).
 */
export async function attachToOrder(attachments: UploadedAttachment[], params: AttachToOrderParams): Promise<void> {
  if (attachments.length === 0) return
  const rows = attachments.map((a) => ({
    id: a.id ?? crypto.randomUUID(),
    order_id: params.orderId,
    account_id: params.accountId,
    storage_path: a.storage_path,
    mime: a.mime,
    size_bytes: a.size_bytes,
    caption: a.caption ?? null,
    uploaded_by: params.uploadedBy ?? null,
  }))

  const { error } = await (supabase as any)
    .from('order_attachments')
    .upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
}

/**
 * 删除一组已上传的 storage 对象 (失败回滚 / 客户取消订单后清理).
 * 静默吞错 (storage 已无 object 时忽略).
 */
export async function removeStorageObjects(paths: string[]): Promise<void> {
  if (paths.length === 0) return
  try {
    await supabase.storage.from(BUCKET).remove(paths)
  } catch {
    // 静默
  }
}

export interface OrderAttachmentRow {
  id: string
  order_id: string
  account_id: string
  storage_path: string
  mime: string
  size_bytes: number
  caption: string | null
  uploaded_by: string | null
  created_at: string
}

/**
 * 拉取指定订单的全部附件元数据。
 * 由 OrderDetailPage 调用，配合 attachmentPublicUrl() 拼图。
 *
 * RLS：
 *   - admin 走 order_attachments_admin_all 全权
 *   - 客户走 order_attachments_read（按 account_id 父账号子树）
 */
export async function fetchOrderAttachments(orderId: string): Promise<OrderAttachmentRow[]> {
  const { data, error } = await supabase
    .from('order_attachments')
    .select('id, order_id, account_id, storage_path, mime, size_bytes, caption, uploaded_by, created_at')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as OrderAttachmentRow[]
}

/**
 * 拼 public URL（bucket 是 PUBLIC 时直接拼）。
 * 失败/老订单路径漂移时, 详情页会回退到 signedUrl。
 */
export function attachmentPublicUrl(storage_path: string): string {
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(storage_path)
  return data.publicUrl
}

/**
 * 拼签名 URL（bucket 是 PRIVATE 时使用）。
 * 有效期 1 小时, 详情页一次性使用足够。
 * 失败返回 null（object 不存在 / 权限拒绝）。
 */
export async function attachmentSignedUrl(storage_path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storage_path, 3600)
  if (error) return null
  return data?.signedUrl ?? null
}

/**
 * useOrderAttachments —— reactive 容器.
 * 选图阶段只持有本地 File + blob URL. 提交订单时统一上传.
 */
export function useOrderAttachments() {
  const items = ref<Array<PendingAttachment & { progress?: number; error?: string }>>([])
  const uploading = ref(false)

  /**
   * 选图阶段: 校验 + 创建本地预览, push 到 items.
   * 立即返回 (同步). 客户端不调用 storage.
   */
  const add = (file: File, _unusedAccountId: string, caption?: string) => {
    if (items.value.length >= MAX_ATTACHMENTS) {
      throw new Error(msgText('clientErrors.limit', { n: MAX_ATTACHMENTS }))
    }
    validateAttachment(file)
    const entry: PendingAttachment & { progress?: number; error?: string } = {
      id: crypto.randomUUID(),
      file,
      local_url: URL.createObjectURL(file),
      mime: file.type,
      size_bytes: file.size,
      caption,
      storage_path: '',
      progress: 0,
    }
    items.value.push(entry)
    return entry
  }

  const remove = (idx: number) => {
    const it = items.value[idx]
    if (!it) return
    items.value.splice(idx, 1)
    if (it.local_url) URL.revokeObjectURL(it.local_url)
  }

  const uploadAll = async (orderId: string, accountId: string, uploadedBy?: string | null, onlyId?: string) => {
    if (uploading.value) throw Error('UPLOAD_IN_PROGRESS')
    uploading.value = true
    const uploaded: UploadedAttachment[] = []
    try {
      for (const it of items.value.slice()) {
        if (it.linked || (onlyId && onlyId !== it.id)) continue
        it.error = undefined
        try {
          if (!it.storage_path) {
            const result = await uploadOrderAttachment(it.file, {
              accountId,
              orderId,
              caption: it.caption,
              onProgress: (p) => {
                it.progress = p
              },
            })
            it.storage_path = result.storage_path
          }
          if (!it.storage_path.startsWith(accountId + '/' + orderId + '/')) throw Error('ATTACHMENT_ORDER_CHANGED')
          const row = {
            id: it.id,
            storage_path: it.storage_path,
            mime: it.mime,
            size_bytes: it.size_bytes,
            caption: it.caption,
            local_url: it.local_url,
          }
          await attachToOrder([row], { orderId, accountId, uploadedBy })
          it.linked = true
          uploaded.push(row)
        } catch (error) {
          it.error = error instanceof Error ? error.message : String(error)
        }
      }
      if (items.value.some((it) => !it.linked)) throw Error('ATTACHMENTS_INCOMPLETE')
      return uploaded
    } finally {
      uploading.value = false
    }
  }

  /**
   * 清本地状态, 不碰 storage.
   * 订单提交成功后调用 — storage 里的对象已被 order_attachments 表引用,
   * 不能删.
   */
  const reset = () => {
    for (const it of items.value) {
      if (it.local_url) URL.revokeObjectURL(it.local_url)
    }
    items.value = []
  }

  if (getCurrentScope())
    onScopeDispose(() => {
      for (const it of items.value) URL.revokeObjectURL(it.local_url)
    })
  const successful = computed(() => items.value.filter((it) => it.linked))
  return { items, uploading, add, remove, reset, uploadAll, successful }
}
