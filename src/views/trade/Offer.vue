<script setup lang="ts">
import { sharedShowroom } from '@/lib/sharedShowroom'
import { computed, ref } from 'vue'
import { safeImage, total, money, type Snapshot } from './model'
import { words } from './words'
import { download } from './sheets'
import { Download, Printer, Share2 } from 'lucide-vue-next'
const props = defineProps<{ data: Snapshot }>()
const w = computed(() => words(props.data.language))
const quote = computed(() => props.data.type === 'quote')
const amount = computed(() => total(props.data.lines, props.data.discount, props.data.delivery))
const priced = computed(() => props.data.lines.every((x) => x.price != null && String(x.price) !== ''))
const fmt = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(v).replaceAll(',', ' ')
const theme = computed(() => (/^#[0-9a-f]{6}$/i.test(props.data.theme) ? props.data.theme : '#155e52'))
const logo = computed(() =>
  /^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(props.data.logo) ? props.data.logo : '',
)
const busy = ref(false),
  err = ref(false)
async function exportFile(mode: string) {
  if (busy.value) return
  busy.value = true
  err.value = false
  try {
    const d = props.data,
      s = w.value
    const pages: Blob[] = []
    const per = mode === 'pdf' ? 6 : 4
    for (let i = 0; i < d.lines.length; i += per) {
      const c = document.createElement('canvas')
      c.width = 1080
      c.height = 1528
      const ctx = c.getContext('2d')!
      const text = (v: unknown, x: number, y: number, size = 28, color = '#17332d', bold = false, width = 950) => {
        ctx.font = (bold ? 'bold ' : '') + size + 'px sans-serif'
        ctx.fillStyle = color
        ctx.fillText(String(v ?? ''), x, y, width)
      }
      const img = async (url: string, x: number, y: number, size: number) => {
        if (!url) return
        const im = new Image()
        im.crossOrigin = 'anonymous'
        im.src = url
        await im.decode()
        const zoom = size / Math.max(im.naturalWidth, im.naturalHeight)
        ctx.drawImage(
          im,
          x + (size - im.width * zoom) / 2,
          y + (size - im.height * zoom) / 2,
          im.width * zoom,
          im.height * zoom,
        )
      }
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 1080, c.height)
      ctx.fillStyle = theme.value
      ctx.fillRect(0, 0, 1080, 150)
      await img(logo.value, 45, 30, 90)
      text(d.shop || d.title, logo.value ? 158 : 55, 73, 43, 'white', true, 825)
      text(d.contact, logo.value ? 158 : 55, 119, 27, 'white', false, 825)
      text(d.title, 55, 213, 39, theme.value, true, 700)
      text(d.number, 755, 210, 23, theme.value, false, 280)
      text(
        s('expires') +
          ' ' +
          d.until.slice(0, 10) +
          '   ·   ' +
          d.currency +
          '    ' +
          (i / per + 1) +
          ' / ' +
          Math.ceil(d.lines.length / per),
        55,
        259,
        24,
      )
      const one = d.lines.length === 1
      for (const [j, l] of d.lines.slice(i, i + per).entries()) {
        const y = 295 + j * (mode === 'pdf' ? 151 : 223)
        const dim = one ? 620 : mode === 'pdf' ? 130 : 200
        await img(safeImage(l.image), one ? 230 : 55, y, dim)
        const x = one ? 55 : dim + 78,
          top = one ? 966 : y + 43
        text(l.name, x, top, 36, theme.value, true, 475)
        text([l.size, l.grade, l.shade].filter(Boolean).join(' · '), x, top + 41, 26)
        if (quote.value) text(l.qty + ' ' + s('boxes') + '   /   ' + l.area + ' m²', x, top + 76, 25)
        text(
          l.price == null ? s('noPrice') : fmt(+l.price) + ' ' + d.currency + ' / m²',
          745,
          top,
          26,
          theme.value,
          true,
          282,
        )
        if (l.price != null && quote.value)
          text(fmt(money(l.area * l.price)), 745, top + 52, 32, theme.value, true, 282)
      }
      if (quote.value && priced.value) {
        text(s('discount') + '  ' + fmt(+d.discount) + '      ' + s('delivery') + '  ' + fmt(+d.delivery), 55, 1250, 26)
        text(s('total') + '   ' + fmt(amount.value) + ' ' + d.currency, 55, 1322, 45, theme.value, true)
      }
      text(d.note, 55, 1400, 24)
      text(s('public'), 55, 1470, 23, '#516c62')
      pages.push(await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no()), 'image/jpeg', 0.94)))
    }
    if (mode === 'pdf') {
      const { PDFDocument } = await import('pdf-lib')
      const pdf = await PDFDocument.create()
      for (const blob of pages) {
        const pic = await pdf.embedJpg(await blob.arrayBuffer())
        pdf.addPage([595, 842]).drawImage(pic, { x: 0, y: 0, width: 595, height: 842 })
      }
      download(new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' }), d.number + '.pdf')
    } else {
      const files = pages.map((b, i) => new File([b], d.number + '-' + (i + 1) + '.jpg', { type: b.type }))
      if (mode === 'share' && navigator.canShare?.({ files })) await navigator.share({ files })
      else if (files.length === 1) download(files[0]!, files[0]!.name)
      else {
        const { default: Zip } = await import('jszip')
        const z = new Zip()
        files.forEach((f) => z.file(f.name, f))
        download(await z.generateAsync({ type: 'blob' }), d.number + '.zip')
      }
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') err.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="offer" :style="{ '--ink': theme }">
    <header>
      <img v-if="logo" :src="logo" alt="" />
      <div>
        <b>{{ data.shop || data.title }}</b>
        <p>{{ data.contact }}</p>
      </div>
    </header>
    <div class="sheet">
      <small>
        {{ data.number }} · {{ data.date.slice(0, 10) }}
        <span v-if="data.version">· v{{ data.version }}</span>
      </small>
      <h2 v-if="data.shop && data.title !== data.shop">{{ data.title }}</h2>
      <p>
        {{ w('expires') }} {{ data.until.slice(0, 10) }}
        <span v-if="priced">· {{ data.currency }}</span>
      </p>
      <div :class="{ album: !quote }">
        <article v-for="(l, i) in data.lines" :key="i">
          <a v-if="safeImage(l.image)" :href="safeImage(l.image)" target="_blank" rel="noreferrer">
            <img :src="safeImage(l.image)" :alt="l.name" />
          </a>
          <div class="grow">
            <b>{{ l.name }}</b>
            <p>{{ l.size }} · {{ l.grade }} {{ l.shade }}</p>
            <p v-if="quote">{{ l.qty }} {{ w('boxes') }} · {{ l.area }} ㎡</p>
          </div>
          <div>
            <b>{{ l.price == null ? w('noPrice') : fmt(+l.price) + ' / ㎡' }}</b>
            <p v-if="quote && l.price != null">{{ fmt(money(l.price * l.area)) }}</p>
          </div>
        </article>
      </div>
      <template v-if="quote && priced">
        <p v-if="+data.discount || +data.delivery">
          {{ w('discount') }} −{{ fmt(+data.discount) }} · {{ w('delivery') }} +{{ fmt(+data.delivery) }}
        </p>
        <h2>{{ w('total') }} {{ fmt(amount) }} {{ data.currency }}</h2>
      </template>
      <p class="whitespace-pre-wrap">{{ data.note }}</p>
      <footer>
        <small>{{ w('public') }}</small>
      </footer>
      <div class="exports flex flex-wrap gap-2 mt-4">
        <a
          v-if="sharedShowroom(data.scene)"
          class="self-center underline"
          :href="'/showroom/view?plan=' + encodeURIComponent(data.scene)"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ w('room') }}
        </a>
        <button :disabled="busy" @click="exportFile('pdf')">
          <Printer :size="16" />
          PDF
        </button>
        <button :disabled="busy" @click="exportFile('img')">
          <Download :size="16" />
          {{ w('download') }}
        </button>
        <button :disabled="busy" @click="exportFile('share')">
          <Share2 :size="16" />
          {{ w('share') }}
        </button>
      </div>
      <p v-if="err" role="alert">{{ w('error') }}</p>
    </div>
  </section>
</template>
<style scoped>
.offer {
  background: white;
  color: #163b34;
  overflow: hidden;
  border-radius: 20px;
  border: 1px solid #dce7e1;
  overflow-wrap: anywhere;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
header {
  background: var(--ink);
  padding: 24px;
  color: white;
  display: flex;
  align-items: center;
  gap: 14px;
}
header img {
  width: 54px;
  height: 54px;
  object-fit: contain;
}
header b {
  font-size: 21px;
}
header p {
  color: white;
}
.sheet {
  padding: clamp(14px, 3vw, 28px);
}
h2 {
  font-weight: 700;
  font-size: 21px;
  color: var(--ink);
  margin: 8px 0;
}
article {
  display: flex;
  gap: 12px;
  align-items: center;
  border-top: 1px solid #e3ebe7;
  margin: 15px 0;
  padding-top: 15px;
  flex-wrap: wrap;
}
article img {
  height: 60px;
  width: 60px;
  object-fit: cover;
  border-radius: 10px;
}
.album {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr));
  gap: 12px;
}
.album article {
  display: block;
}
.album img {
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  object-fit: contain;
  margin-bottom: 10px;
}
p,
small {
  color: #586f66;
}
footer {
  border-top: 1px solid #ddd;
  margin-top: 24px;
  padding-top: 12px;
}
button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #eef4f1;
  color: var(--ink);
  padding: 10px 13px;
  border-radius: 12px;
}
.exports button {
  flex: 1;
  min-height: 44px;
  justify-content: center;
  font-size: 14px;
  padding: 8px;
  white-space: nowrap;
}
.exports button:hover {
  background: #daede4;
}
.offer {
  font-variant-numeric: tabular-nums;
  box-shadow: 0 8px 32px #0f36280a;
}
.offer header p {
  color: #ffffffed;
}
@media (max-width: 480px) {
  .exports button {
    font-size: 13px;
  }
  .offer header {
    padding: 18px;
  }
  .sheet {
    padding: 16px;
  }
}
</style>
