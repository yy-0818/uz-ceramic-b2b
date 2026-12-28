import type { GuideTopic } from './guideTopics'

// Prefer specific tasks over menu nouns ("change my account password", "stock allocation").
// These are search terms only. Visible destinations come from the signed-in user's menu.
const topics: Record<GuideTopic, RegExp> = {
  password: /密码|口令|password|парол|parol/,
  language: /语言|(?:切换|切到|改成|换成)(?:中|英|俄|乌兹别克|乌)[语文]|language|язык|\btil(?:ni|ini|lar)?\b/,
  testCustomers: /测试客户|测试账号|test (?:customer|client|account|mijoz)|тестов.{0,8}клиент|sinov mijoz/,
  children: /子[账帐][号户]|子用户|sub[ -]?account|child account|дочерн|субаккаунт|quyi hisob|subakkaunt|subhisob/,
  assign:
    /分配|库存组|商品授权|客户组|stock group|assign|allocation|распредел|групп.{0,8}(?:склад|запас)|zaxira guruh|taqsim|biriktir/,
  permissions: /权限|授权|permission|access rights|прав.{0,5}доступ|ruxsat/,
  staff: /员工|店员|开单员|管理员管理|团队成员|staff|employee|сотрудник|персонал|xodim/,
  accounts:
    /客户管理|管理客户|客户档案|[账帐]号管理|管理[账帐]号|客户列表|客户账号|客户账户|添加客户|新建客户|客户资料|[账帐]号(?:在哪|入口|页面)|customer account|\b(?:clients|customers|accounts)\b|клиент|аккаунты|mijoz|hisoblar/,
  notifications: /通知|消息中心|提醒|notification|alert|уведомлен|оповещен|bildirishnoma|xabarnoma/,
  favorites: /收藏|加星|星标|favou?rite|saved tiles|избранн|saralangan/,
  recent:
    /浏览记录|最近浏览|刚才?看过|之前看过|recently viewed|viewing history|недавн|истори.{0,3} просмотр|yaqinda ko'r/,
  area: /按(?:面积|需求)找(?:货|砖)|用量工具|面积计算器|find (?:tiles )?by area|по площади|maydon bo'yicha/,
  showroom: /展厅|样板间|试铺|铺贴预览|铺贴效果|效果图|showroom|room preview|preview tiles|салон|шоурум|ko'rgazma/,
  receipts: /入库|到货记录|到货明细|新到货|receipts?|arrivals?|incoming stock|поступлен|приход|kirim/,
  products: /产品大全|商品管理|产品管理|管理商品|管理产品|all products|manage products|товары|mahsulotlar/,
  purchase: /采购|批量(?:下单|订货)|文字清单|purchas(?:ing|e cent(?:er|re))|bulk order|закуп|xaridlar/,
  sales: /销售|报价单|sales|quote|продаж|savdo/,
  cart: /购物车|购物袋|确认下单|\bcart\b|basket|check ?out|корзин|savat/,
  reservations:
    /(?<!非|未|不含|排除)预留(?!.{0,6}损耗)|(?<!non[ -]|un)reserv(?:ation|ed)|(?<!без )резерв|\bband (?:qil|zaxira)/,
  order:
    /下单(?!记录|历史|进度)|订货|下订单|创建订单|提交订单|新建订单|(?:place|create|make|submit) (?:an? |my )?order|how (?:do i |can i |to )order\b|(?:сделать|оформить|создать) заказ|заказать|buyurtma (?:ber|qil)/,
  orders: /订单|定单|下单记录|下单历史|下单进度|单号|发货进度|发货状态|物流|购买记录|\borders?\b|заказ|buyurtma/,
  prices: /价[格目单]|报价|单价|price|прайс|цен[ауы]|narx/,
  inventory: /库存|仓库|存货|余货|inventory|\bstock\b|warehouse|остатк|склад|ombor|qoldiq/,
  catalog:
    /商品|产品|选砖|(?:买|找)(?:瓷)?砖|挑砖|瓷砖目录|catalog|browse tiles|\bproducts?\b|каталог|katalog|mahsulot/,
  workspace:
    /工作台|待办|常用入口|导航栏|快捷入口|workspace|dashboard|shortcuts|рабоч.{0,5}стол|быстрый доступ|ish stoli|tezkor kirish/,
  settings: /设置|个人资料|个人信息|偏好|settings|profile|настройк|профил|sozlama|profil/,
}
const keys = Object.keys(topics) as GuideTopic[]

function normalize(input: string) {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’ʻʼ]/g, "'")
    .replace(/[\p{P}\s]+/gu, (s) => (s === "'" ? s : ' '))
    .trim()
    .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, '')
}

export function guideMatches(topic: GuideTopic, query: string) {
  const text = normalize(query)
  if (topic === 'inventory' && topics.reservations.test(text)) return false
  return !text || topics[topic].test(text)
}

const page = [
  /^(?:请问|请告诉我)?(?:这(?:个|一)?页(?:面)?|这里|这儿|当前页(?:面)?|本页|这个界面)(?:应该|该|要|可以)?(?:怎么用|如何使用|怎么操作|怎么弄|能(?:做|干)什么|有(?:哪些|什么)功能|有什么用|可以做什么|是(?:做|干)什么的)(?:呢|啊|呀|吗)?$/,
  /^(?:how (?:do i|can i|to) use this page|what can i do (?:here|on this page))$/,
  /^(?:как пользоваться этой страницей|что (?:можно|я могу) (?:здесь делать|делать здесь))$/,
  /^(?:bu sahifadan qanday foydalanaman|bu yerda nima (?:qilishim|qilsa) mumkin)$/,
]

export function isPageGuide(question: string) {
  const text = normalize(question)
  return page.some((pattern) => pattern.test(text))
}

const start = [
  ...page,
  /^(?:你好|请问|请)?(?:我是|我)?(?:新手|新来的|新人|新用户|第一次用|刚开始用|刚注册|新手入门|入门|帮助|怎么用|如何使用|怎么开始|从哪(?:里|儿)?开始|找不到(?:功能|入口)|功能菜单|功能列表|你能做什么|你能帮我做什么|平台怎么用|(?:功能|操作|使用|新手)(?:引导|指南|导航|介绍|指引|教程|入口|大全)|全部功能|找功能|不知道怎么用)(?:呢|啊|呀|吗)?$/,
  /(?:平台|系统|软件|网站|tileport|新手|新来的|新用户|刚注册|第一次用) ?(?:该|我该|要|请问|应该|这里)?(?:怎么用|怎么操作|怎么开始|如何使用|从哪.{0,2}开始|有什么功能|有哪些功能|介绍一下)(?:呢|啊|呀|吗)?$|^(?:有哪些功能|有什么功能|(?:怎么用|如何使用) ?(?:这个)?(?:平台|系统|tileport))$/,
  /^(?:我)?(?:第一次|刚开始)(?:使用|用|登录)(?:这个平台|这个系统| ?tileport)?(?:该怎么做|该干嘛|该怎么办|怎么上手)?$|(?:请|帮我)?介绍(?:一下|下)?(?:这个)?(?:平台|系统|tileport)(?:功能|有哪些功能)?$/,
  /(?:不知道|不清楚)(?:该|要|应该)?(?:怎么用|从哪(?:里|儿)?开始|怎么开始|怎么操作)$|(?:平台|系统|tileport) ?(?:可以|能)(?:做|干)什么$|(?:怎么找功能|找不到功能入口|所有功能在哪|全部功能在哪)/,
  /^(?:help|guide|getting started|(?:i'm|i am) new(?: here| to tileport)?|how (?:do i|to) (?:get started|use tileport)|where (?:do i|to) start|я новичок|с чего начать|как пользоваться tileport|помощь|men yangiman|qayerdan boshlayman|yordam)$/,
]

// A noun alone can be an existing shortcut or a follow-up to a tile query.
// Reserve the guide for navigation and instructions, never infer it from the noun alone.
const navigation = [
  /^(?:我想|我要|想要|想|我需要|带我|帮我去)(?:去|学|试试|看看|看|查看|进入|打开)?(?:怎么)?(?:下单|下订单|订货|买砖|批量下单|订单(?:进度)?|购物车|展厅|改密码|切换语言|销售助手|采购中心|通知|产品大全|设置)(?:呢|吧|了)?$/,
  /^(?:我的收藏|收藏夹|最近浏览|浏览记录|按需求找货|按面积找货|按面积找砖)$/,
  /^(?:我的购物车|购物车|订单中心|瓷砖展厅|展厅|设置|[账帐][号户]设置|产品大全|采购中心|销售助手|通知中心|我的工作台|权限模型|价格表)$/,
  /在哪|从哪|去哪|哪里|哪儿|哪[找看点]|哪个菜单|找不到|怎么进|带我去|打开|点开|跳到|跳转|进入|入口(?!处|铺|用|玄关|地砖|瓷砖)|菜单|按钮|页面|教程|指引|引导/,
  /(?:怎么|如何|怎样|咋)(?:样|才能|能|可以|去|来|批量|给(?:客户|员工)|把语言|在手机上)?(?:用|操作|使用|弄|办|查|看|找|搜|设置|修改|改|更改|切换|换|预览|试铺|制作|做报价|下单|下订单|订货|买砖|购买|采购|创建|添加|提交|管理|分配|开通|导入|邀请|开启|关闭)|(?:改|换|重置)(?:登录|我的)?密码|(?:切换|改|换|设置)语言|(?:切换|切到|改成|换成)(?:中|英|俄|乌兹别克|乌)[语文]/,
  /\b(?:where|take me to|go to|open|navigate|find the|can't find|cannot find|how (?:can i|do i|to) (?:find|view|see|check|access|use|change|switch|set|track|place|order|create|manage|add|buy|show|prepare|preview|browse|assign)|change my password|switch language)\b/,
  /где|куда нажать|как (?:мне |можно )?(?:открыть|посмотреть|изменить|поменять|сменить|оформить|заказать|отследить|сделать|проверить|перейти|найти|добавить|создать|настроить)|откро[йи]|не могу найти|перейти к/,
  /\b(?:qayer|qanday (?!plitka|mahsulot|model)|oching|topolma|topa olmay)/,
]
const missing =
  /入口|菜单|按钮|功能在哪|页面在哪|带我去|\b(?:menu|page|button|tab|feature|take me to)\b|меню|страниц|кнопк|menyu|tugma|sahifa/

export function guideIntent(question: string): GuideTopic | 'start' | 'unknown' | undefined {
  const text = normalize(question)
  if (!text) return
  if (topics.children.test(text) && /权限|授权|开通|开启|关闭|允许|启用|доступ|permission|ruxsat/.test(text))
    return 'children'
  // Reservation details can only be verified in their own report. Never answer with regular stock.
  if (
    topics.reservations.test(text) &&
    /预留库存|预留单|我的预留|reserved stock|резерв.{0,6}остат|band qilingan zaxira/.test(text)
  )
    return 'reservations'
  if (
    /(?:适合|可以|能|应该|建议)(?:铺|用|贴|放)?在?哪[里儿]|(?:入口|玄关).{0,8}(?:选什么|铺什么|用什么|推荐|适合)/.test(
      text,
    )
  )
    return
  if (start.some((pattern) => pattern.test(text))) return 'start'
  if (navigation.some((pattern) => pattern.test(text))) {
    const topic = keys.find((key) => topics[key].test(text))
    if (topic) return topic
    if (missing.test(text)) return 'unknown'
  }
}

export function asksForNextStep(question: string) {
  return /^(?:然后呢|再然后呢|接下来(?:呢|怎么做|怎么操作)?|下一步(?:呢|怎么做|怎么操作)?|what(?:'s| is) next|next step|что дальше|дальше|keyin(?: nima)?|keyingi qadam)$/.test(
    normalize(question),
  )
}
