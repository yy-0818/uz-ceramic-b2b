export const finishes = {
  glossy: { roughness: 0.25, clearcoat: 0.42, clearcoatRoughness: 0.22, envMapIntensity: 0.54, reflection: 1 },
  satin: { roughness: 0.46, clearcoat: 0.16, clearcoatRoughness: 0.42, envMapIntensity: 0.32, reflection: 0.51 },
  matte: { roughness: 0.78, clearcoat: 0.035, clearcoatRoughness: 0.72, envMapIntensity: 0.16, reflection: 0.16 },
}
export type Finish = keyof typeof finishes

// Snapshot of price_products for offline browsing. 36E only specifies dimensions.
const defaults = new Map<string, Finish>()
for (const code of '12P 12B 12S 12G 12Y 12SG 12SY 12PH 12H 12M 60P 60S 60H 60M'.split(' ')) defaults.set(code, 'glossy')
for (const code of '12E 12DE 12GL 12L 12F 12J 12JH 12R 60F 60J 60R 60E'.split(' ')) defaults.set(code, 'matte')

export function surface(category: string, groups: ReadonlyMap<string, string>) {
  const code = category
    .split(/[、;；,，]/)[0]
    .trim()
    .toUpperCase()
  const group = groups.get(code)
  const finish: Finish | undefined =
    group === undefined
      ? defaults.get(code)
      : /哑光|哑面/.test(group)
        ? 'matte'
        : /柔光/.test(group)
          ? 'satin'
          : /亮面|亮光/.test(group)
            ? 'glossy'
            : undefined
  return { finish, span: code.startsWith('12') ? 1200 : 600 }
}
