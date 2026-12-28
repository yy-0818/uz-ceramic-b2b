import { describe, expect, it } from 'vitest'
import { guideIntent, guideMatches, isPageGuide } from '../src/lib/guideIntent'
import { assistantLabels, labels, starters } from '../src/lib/pilotLabels'

describe('feature guide', () => {
  it.each([
    ['你好，我是新来的！', 'start'],
    ['第一次用这个平台，有哪些功能？', 'start'],
    ['怎么用', 'start'],
    ['我是新手，从哪里开始', 'start'],
    ['我第一次登录 TilePort', 'start'],
    ['平台功能太多，我不知道从哪开始', 'start'],
    ['我想下单', 'order'],
    ['我要看订单进度', 'orders'],
    ['预留库存有多少？', 'reservations'],
    ['非预留库存在哪查询？', 'inventory'],
    ['在哪里查看不含预留的库存？', 'inventory'],
    ['普通库存入口在哪', 'inventory'],
    ['Where do I see non-reserved stock?', 'inventory'],
    ['我刚才看过的商品从哪找？', 'recent'],
    ['我收藏的商品在哪', 'favorites'],
    ['按需求找货', 'area'],
    ['你能帮我做什么', 'start'],
    ['展厅', 'showroom'],
    ['账户设置', 'settings'],
    ['购物车', 'cart'],
    ['我想下单怎么弄？', 'order'],
    ['请问怎么 创建订单', 'order'],
    ['订单从哪看？', 'orders'],
    ['我之前的下单记录在哪里？', 'orders'],
    ['怎么查看商品库存', 'inventory'],
    ['在哪看我的预留库存', 'reservations'],
    ['每日入库的入口在哪？', 'receipts'],
    ['去哪看商品价格表', 'prices'],
    ['带我去展厅', 'showroom'],
    ['请打开商品页', 'catalog'],
    ['找不到购物车', 'cart'],
    ['采购中心怎么操作', 'purchase'],
    ['怎么批量下单', 'purchase'],
    ['怎么制作报价单', 'sales'],
    ['如何给客户分配库存', 'assign'],
    ['怎么给员工设置权限', 'permissions'],
    ['怎么把语言改成俄文', 'language'],
    ['销售助手怎么用', 'sales'],
    ['请问 在 哪 改 密 码？', 'password'],
    ['我想切换语言', 'language'],
    ['怎么给子账号开启预留库存权限', 'children'],
    ['怎么添加子账号', 'children'],
    ['在哪里改个人资料', 'settings'],
    ['哪里能看通知', 'notifications'],
    ['待办在哪里', 'workspace'],
    ['找不到产品大全入口', 'products'],
    ['客户库存组在哪分配', 'assign'],
    ['去哪管理客户账号', 'accounts'],
    ['如何添加员工', 'staff'],
    ['在哪修改员工权限', 'permissions'],
    ['测试客户管理入口', 'testCustomers'],
    ['找不到退货入口', 'unknown'],
    ['I’m new here.', 'start'],
    ['Where is my cart?', 'cart'],
    ['How do I place an order?', 'order'],
    ['How can I track my order?', 'orders'],
    ['Where is the returns button?', 'unknown'],
    ['С чего начать?', 'start'],
    ['Где посмотреть остатки?', 'inventory'],
    ['Как оформить заказ?', 'order'],
    ['Как сменить пароль?', 'password'],
    ['Men yangiman', 'start'],
    ['Parolni qanday o‘zgartiraman?', 'password'],
    ['Ko‘rgazma qayerda?', 'showroom'],
    ['Buyurtmalarimni qayerdan ko‘raman?', 'orders'],
  ])('identifies %s', (question, expected) => {
    expect(guideIntent(question)).toBe(expected)
  })

  it('distinguishes contextual help from a destination or a generic introduction', () => {
    for (const text of [
      '这个页面怎么用',
      '这里能做什么？',
      '这一页怎么操作',
      'How do I use this page?',
      'Как пользоваться этой страницей?',
      'Bu yerda nima qilishim mumkin?',
    ]) {
      expect(isPageGuide(text), text).toBe(true)
      expect(guideIntent(text)).toBe('start')
    }
    for (const text of ['怎么用', '在这个页面怎么查库存', '库存查询页面怎么用', '这里有浅灰色的砖吗']) {
      expect(isPageGuide(text), text).toBe(false)
    }
  })

  it('supports directory keywords without requiring a question', () => {
    expect(guideMatches('password', '改密码')).toBe(true)
    expect(guideMatches('password', '库存')).toBe(false)
    expect(guideMatches('showroom', '  试铺 ')).toBe(true)
    expect(guideMatches('inventory', 'Stock')).toBe(true)
    expect(guideMatches('receipts', '入库')).toBe(true)
    expect(guideMatches('cart', ' ')).toBe(true)
  })

  it('leaves all existing assistant actions and prompts in the AI conversation', () => {
    for (const locale of ['zh', 'en', 'ru', 'uz'] as const) {
      const { stock, price, order } = labels[locale]
      const { stockTotal, top, ideas } = assistantLabels[locale]
      const prompts = [...starters[locale], stockTotal, top, ...ideas].map(([, text]) => text)
      for (const text of [stock, price, order, ...prompts]) expect(guideIntent(text), text).toBeUndefined()
    }
  })

  it('keeps stock details, recommendations, ordinary questions and transactions out of navigation', () => {
    for (const text of [
      '帮我查库存',
      '查一下今天的入库',
      'demo 0601 呢',
      '价格是多少',
      '查查订单',
      '帮我下单10箱',
      '帮我下单',
      '你知道什么',
      '我是新手，客厅怎么选砖',
      '玄关入口处用什么砖',
      '这款产品适合铺在哪里？',
      '这个客厅到底要预留多少损耗？',
      '怎么按面积算箱数？',
      '这个规格的产品库存多少钱',
      '能帮我确认客户A能买到B36E1907吗？',
      '帮我开通客户权限',
      '我要查账',
      'How many boxes are in stock?',
      'How do I choose the best products?',
      'Покажи остатки',
      'Omborda qanday plitkalar bor?',
    ])
      expect(guideIntent(text), text).toBeUndefined()
  })
})
