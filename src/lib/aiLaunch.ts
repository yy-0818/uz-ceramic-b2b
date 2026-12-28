export const aiCampaign = 'tileport-ai-launch-v1'

const copy = {
  zh: [
    '📢 TilePort AI 客服已上线',
    '点击屏幕右侧的客服按钮，选择置顶的「AI 智能客服」。试试问「在哪里看订单？」或「35 平米的客厅怎么选砖？」',
    'AI 客服可以帮你选砖、查库存、找功能入口。可用功能以账号权限为准。',
  ],
  ru: [
    '📢 В TilePort появился ИИ-помощник',
    'Нажмите кнопку чата справа и выберите ИИ-помощника в начале списка. Спросите «Где мои заказы?» или «Какую плитку выбрать для гостиной площадью 35 м²?»',
    'ИИ-помощник поможет выбрать плитку, проверить остатки и найти нужный раздел. Возможности зависят от прав доступа.',
  ],
  uz: [
    '📢 TilePort AI yordamchisi ishga tushdi',
    'O‘ngdagi chat tugmasini bosing va ro‘yxat boshidagi AI yordamchisini tanlang. “Buyurtmalarim qayerda?” yoki “35 m² mehmonxonaga qanday plitka tanlay?” deb so‘rang.',
    'AI yordamchisi plitka tanlash, qoldiqlarni tekshirish va kerakli bo‘limni topishda yordam beradi. Imkoniyatlar hisob ruxsatlariga bog‘liq.',
  ],
  en: [
    '📢 Meet the TilePort AI assistant',
    'Open the chat button on the right and select the AI assistant at the top. Try “Where are my orders?” or “Which tiles would suit a 35 m² living room?”',
    'The AI assistant can help you choose tiles, check stock and find features. Availability depends on your account permissions.',
  ],
} as const
export function aiLaunchText(locale: keyof typeof copy, linked: boolean) {
  const [title, instructions, overview] = copy[locale] ?? copy.en
  return { title, body: linked ? instructions : overview }
}
