import type { Locale } from './i18n'

// Each pair is a task title and a short instruction for the destination page.
export const guideTopics = {
  catalog: {
    zh: ['找瓷砖', '知道型号就直接搜索。还没选好，可以按分类浏览，点开喜欢的款式看规格。'],
    en: ['Browse tiles', 'Search by model or browse a category. Select a tile to see its specifications.'],
    ru: [
      'Подобрать плитку',
      'Найдите модель через поиск или выберите категорию. Откройте плитку, чтобы посмотреть характеристики.',
    ],
    uz: ['Plitka tanlash', 'Modelni qidiring yoki toifani tanlang. Tavsifini ko‘rish uchun plitkani oching.'],
  },
  favorites: {
    zh: ['找收藏的商品', '打开「我的收藏」查看已加星的款式。在选品中心点商品旁的星标，就能收藏或取消收藏。'],
    en: [
      'Find saved tiles',
      'Open Favorites to see your saved tiles. Use the star in the product finder to add or remove a tile.',
    ],
    ru: [
      'Найти избранное',
      'Откройте «Избранное». Нажмите звёздочку в разделе подбора плитки, чтобы добавить или убрать модель.',
    ],
    uz: [
      'Saralangan plitkalar',
      'Saqlangan modellarni «Saralangan» bo‘limida ko‘ring. Mahsulotni qo‘shish yoki olib tashlash uchun yulduzchani bosing.',
    ],
  },
  recent: {
    zh: ['找刚看过的款式', '这里显示你在这台设备上最近浏览过的商品。点开型号就可以继续看详情。'],
    en: ['Recently viewed tiles', 'Find tiles you viewed on this device. Select a model to reopen the details.'],
    ru: [
      'Недавние просмотры',
      'Здесь показаны товары, которые вы смотрели на этом устройстве. Выберите модель для просмотра деталей.',
    ],
    uz: [
      'Yaqinda ko‘rilganlar',
      'Shu qurilmada yaqinda ko‘rgan mahsulotlaringizni toping. Tafsilotlar uchun modelni bosing.',
    ],
  },
  area: {
    zh: ['按面积找货', '填铺贴面积和损耗比例。需要同一色号时勾选对应选项，再点「查找」看哪些款式够用。'],
    en: [
      'Find tiles by area',
      'Enter the area and waste percentage. Select Single shade if needed, then choose Find to see which tiles cover the area.',
    ],
    ru: [
      'Подбор по площади',
      'Укажите площадь и процент запаса. Если нужен один тон, отметьте этот пункт и нажмите «Найти».',
    ],
    uz: [
      'Maydon bo‘yicha tanlash',
      'Maydon va zaxira foizini kiriting. Zarur bo‘lsa, «Bir xil tus»ni belgilang va «Qidirish»ni bosing.',
    ],
  },
  showroom: {
    zh: ['预览铺贴效果', '先选一个空间，再点场景中的瓷砖缩略图，换个型号试铺。'],
    en: ['Preview tiles in a room', 'Pick a space, then tap the tile thumbnail in the scene to try another model.'],
    ru: ['Примерить плитку', 'Выберите помещение. Нажмите на миниатюру плитки в сцене, чтобы примерить другую модель.'],
    uz: ['Xonada sinab ko‘rish', 'Xonani tanlang. Boshqa modelni sinash uchun sahnadagi kichik plitka rasmini bosing.'],
  },
  inventory: {
    zh: ['查库存', '输入型号或色号，查看匹配的库存记录和箱数。'],
    en: ['Check stock', 'Enter a model or shade code to see matching stock and box counts.'],
    ru: ['Проверить остатки', 'Введите модель или код тона, чтобы узнать остаток в коробках.'],
    uz: ['Qoldiqni tekshirish', 'Quti sonini ko‘rish uchun model yoki tus kodini kiriting.'],
  },
  reservations: {
    zh: ['查预留库存', '输入预留单号、型号或色号，核对预留日期和箱数。手机上点箱数可展开明细。'],
    en: [
      'Find reserved stock',
      'Search by reservation number, model or shade code. Check the date and box count. On mobile, tap the box count for details.',
    ],
    ru: [
      'Проверить резерв',
      'Найдите резерв по номеру, модели или коду тона. На телефоне нажмите на количество коробок, чтобы открыть подробности.',
    ],
    uz: [
      'Band qilingan tovarni topish',
      'Bandlov raqami, model yoki tus kodi bo‘yicha qidiring. Telefonda tafsilotlarni ko‘rish uchun quti sonini bosing.',
    ],
  },
  receipts: {
    zh: ['看每日入库', '选好日期，按型号筛选。展开入库单就能看到等级、色号和箱数。'],
    en: [
      'Check daily arrivals',
      'Choose a date and filter by model. Expand a receipt to see grades, shades and box counts.',
    ],
    ru: [
      'Посмотреть поступления',
      'Выберите дату и укажите модель. Раскройте документ, чтобы увидеть сорт, тон и количество коробок.',
    ],
    uz: [
      'Kunlik kirimni ko‘rish',
      'Sanani tanlab, model bo‘yicha saralang. Kirim hujjatini ochib, nav, tus va quti sonini ko‘ring.',
    ],
  },
  prices: {
    zh: ['查价格表', '输入产品系列查报价。带「走势」标记的系列，点开还能看历史价格。'],
    en: ['Find a price', 'Search by product series. Select a row marked “History” to see past prices.'],
    ru: ['Найти цену', 'Найдите серию в прайс-листе. В строках с пометкой «График» можно посмотреть историю цен.'],
    uz: [
      'Narxni topish',
      'Mahsulot seriyasini qidiring. Avvalgi narxlarni ko‘rish uchun “Tarix” belgili qatorni bosing.',
    ],
  },
  order: {
    zh: ['第一次下单', '选好型号、等级和色号，填写箱数后加入购物车。点「去下单」，核对后再提交。'],
    en: [
      'Place an order',
      'Choose a model, grade and shade, enter the box count and add it to your cart. Select Checkout to review before submitting.',
    ],
    ru: [
      'Оформить заказ',
      'Выберите модель, сорт и тон, укажите число коробок и добавьте товар в корзину. Нажмите «Оформить» и проверьте заказ перед отправкой.',
    ],
    uz: [
      'Buyurtma berish',
      'Model, nav va tusni tanlang, quti sonini kiritib, savatga qo‘shing. “Buyurtma”ni bosing va yuborishdan oldin tekshiring.',
    ],
  },
  cart: {
    zh: ['核对购物车', '检查型号、色号、箱数和下单账号。只有你确认提交后才会生成订单。'],
    en: [
      'Review your cart',
      'Check the model, shade, box count and ordering account. You place the order only when you confirm and submit.',
    ],
    ru: [
      'Проверить корзину',
      'Сверьте модель, тон, количество коробок и аккаунт. Заказ будет создан только после подтверждения и отправки.',
    ],
    uz: [
      'Savatni tekshirish',
      'Model, tus, quti soni va hisobni tekshiring. Buyurtma faqat tasdiqlab yuborganingizdan so‘ng yaratiladi.',
    ],
  },
  orders: {
    zh: ['查订单进度', '输入订单号，或按状态筛选。点开订单查看处理进度和明细。'],
    en: [
      'Track an order',
      'Search by order number or filter by status. Open an order to check its progress and details.',
    ],
    ru: [
      'Статус заказа',
      'Введите номер заказа или выберите статус. Откройте заказ, чтобы посмотреть этапы обработки и состав.',
    ],
    uz: [
      'Buyurtmani kuzatish',
      'Buyurtma raqamini kiriting yoki holat bo‘yicha saralang. Tafsilotlar va jarayonni ko‘rish uchun buyurtmani oching.',
    ],
  },
  purchase: {
    zh: ['批量采购', '点「文字清单」，每行填一个型号和数量。添加后点「检查库存」，核对哪些商品能加入购物车。'],
    en: [
      'Buy from a list',
      'Select Paste list and enter one model and quantity per line. Add the items, then select Check stock to see what can go in your cart.',
    ],
    ru: [
      'Закупить по списку',
      'Нажмите «Список» и укажите модель и количество в каждой строке. Добавьте позиции и нажмите «Проверить остатки».',
    ],
    uz: [
      'Ro‘yxat bilan xarid qilish',
      '“Ro‘yxat”ni bosing va har qatorga model hamda miqdorni kiriting. Mahsulotlarni qo‘shib, “Qoldiqni tekshirish”ni bosing.',
    ],
  },
  sales: {
    zh: ['制作报价单', '在销售助手里添加商品，填写数量和售价。点「对外预览」，检查客户将看到的内容。'],
    en: [
      'Prepare a quote',
      'Add products and enter quantities and selling prices. Select Public preview to see what your customer will see.',
    ],
    ru: [
      'Составить предложение',
      'Добавьте товары, укажите количество и цены продажи. Нажмите «Предпросмотр», чтобы увидеть предложение глазами клиента.',
    ],
    uz: [
      'Taklif tayyorlash',
      'Mahsulotlarni qo‘shib, miqdor va sotuv narxlarini kiriting. Mijozga qanday ko‘rinishini tekshirish uchun “Ko‘rib chiqish”ni bosing.',
    ],
  },
  notifications: {
    zh: ['查看通知', '点「未读」找新消息，也可以按订单、聊天或入库筛选。'],
    en: ['Check notifications', 'Select Unread for new messages, or filter by orders, chats or arrivals.'],
    ru: [
      'Проверить уведомления',
      'Откройте непрочитанные сообщения или выберите категорию уведомлений о заказах, чатах или поступлениях.',
    ],
    uz: [
      'Bildirishnomalarni ko‘rish',
      'Yangi xabarlar uchun “O‘qilmagan”ni bosing yoki buyurtma, chat va kirim bo‘yicha saralang.',
    ],
  },
  settings: {
    zh: ['找账户设置', '要修改自己的登录密码，请找到「修改密码」。其他可用设置会按你的账号权限显示。'],
    en: [
      'Find account settings',
      'Look for Change password to update your login. Other options depend on your account permissions.',
    ],
    ru: [
      'Открыть настройки аккаунта',
      'Чтобы обновить пароль для входа, найдите раздел «Сменить пароль». Остальные настройки зависят от ваших прав.',
    ],
    uz: [
      'Hisob sozlamalarini topish',
      'Kirish parolini yangilash uchun “Parolni o‘zgartirish” bo‘limini toping. Boshqa sozlamalar ruxsatlaringizga bog‘liq.',
    ],
  },
  password: {
    zh: ['修改密码', '在设置页填当前密码，再输入两次新密码，至少 8 位。请勿在聊天里发送密码。'],
    en: [
      'Change your password',
      'In Settings, enter your current password and type the new one twice. Use at least 8 characters. Keep passwords out of chat.',
    ],
    ru: [
      'Сменить пароль',
      'В настройках введите текущий пароль и дважды новый, не короче 8 символов. Не отправляйте пароли в чат.',
    ],
    uz: [
      'Parolni o‘zgartirish',
      'Sozlamalarda joriy parolni, keyin kamida 8 belgili yangi parolni ikki marta kiriting. Parolni chatga yozmang.',
    ],
  },
  children: {
    zh: ['管理子账户', '按账号或公司搜索，查看子账户权限。子账户默认可查非预留库存，预留库存需单独开启。'],
    en: [
      'Manage subaccounts',
      'Search by account or company to review permissions. Subaccounts can view regular stock by default. Enable reserved stock separately.',
    ],
    ru: [
      'Управлять субаккаунтами',
      'Найдите аккаунт по названию или компании и проверьте права. Обычные остатки доступны по умолчанию. Доступ к резерву включается отдельно.',
    ],
    uz: [
      'Quyi hisoblarni boshqarish',
      'Hisob yoki kompaniya bo‘yicha qidirib, ruxsatlarni tekshiring. Oddiy qoldiq dastlab ochiq. Band qilingan zaxira uchun ruxsatni alohida yoqing.',
    ],
  },
  language: {
    zh: ['切换语言', '打开地球图标菜单，选择中文、英语、俄语或乌兹别克语。'],
    en: ['Switch languages', 'Open the globe menu and choose English, Chinese, Russian or Uzbek.'],
    ru: ['Сменить язык', 'Нажмите на значок глобуса и выберите русский, узбекский, китайский или английский язык.'],
    uz: ['Tilni almashtirish', 'Globus belgisini bosing va o‘zbek, rus, xitoy yoki ingliz tilini tanlang.'],
  },
  workspace: {
    zh: ['设置常用入口', '在工作台点「编辑」，到「常用入口」选出常用功能，再点「完成」。'],
    en: ['Set up shortcuts', 'Select Edit in your workspace. Choose your tools under Shortcuts, then select Done.'],
    ru: [
      'Настроить быстрый доступ',
      'На рабочем столе нажмите «Изменить». В разделе «Избранное» выберите нужные функции и нажмите «Готово».',
    ],
    uz: [
      'Tezkor kirishni sozlash',
      'Ish stolida “Tahrirlash”ni bosing. “Sevimlilar”da kerakli funksiyalarni tanlab, “Tayyor”ni bosing.',
    ],
  },
  products: {
    zh: ['查产品大全', '按型号或分类搜索。切换到图册看图片，切回列表对照不同型号。'],
    en: [
      'Browse all products',
      'Search by model or category. Switch to the gallery for photos or the list to compare models.',
    ],
    ru: [
      'Открыть все товары',
      'Найдите модель или категорию. В галерее можно посмотреть фотографии, а в списке — сравнить модели.',
    ],
    uz: [
      'Barcha mahsulotlarni ko‘rish',
      'Model yoki toifa bo‘yicha qidiring. Rasmlar uchun galereyani, modellarni solishtirish uchun ro‘yxatni tanlang.',
    ],
  },
  assign: {
    zh: ['分配库存', '先查看已有分配规则。需要额外授权时，展开「额外自定义分配」，找到对应组并核对绑定账号。'],
    en: [
      'Assign stock access',
      'Review the current rules. For extra access, expand Additional custom access and check the accounts linked to the group.',
    ],
    ru: [
      'Настроить доступ к остаткам',
      'Проверьте действующие правила. Раскройте «Дополнительный доступ» и сверьте аккаунты, привязанные к нужной группе.',
    ],
    uz: [
      'Qoldiqlarni taqsimlash',
      'Amaldagi qoidalarni tekshiring. “Qoʻshimcha taqsimot”ni oching va kerakli guruhga bog‘langan hisoblarni tekshiring.',
    ],
  },
  accounts: {
    zh: ['查客户账号', '输入客户名称或税号查找账号。也可以先选客户类别，缩小查找范围。'],
    en: [
      'Find a customer account',
      'Search by customer name or tax ID. Choose a customer category to narrow the list.',
    ],
    ru: ['Найти аккаунт клиента', 'Введите название клиента или ИНН. Чтобы сузить поиск, выберите категорию клиентов.'],
    uz: [
      'Mijoz hisobini topish',
      'Mijoz nomi yoki STIR bo‘yicha qidiring. Ro‘yxatni qisqartirish uchun mijoz toifasini tanlang.',
    ],
  },
  staff: {
    zh: ['管理员工账号', '按姓名、邮箱或电话搜索员工。要修改资料，点该成员旁的「编辑」。'],
    en: [
      'Manage staff accounts',
      'Search by name, email or phone. Select Edit next to a team member to update their profile.',
    ],
    ru: [
      'Управлять аккаунтами сотрудников',
      'Найдите сотрудника по имени, почте или телефону. Для правки профиля нажмите «Изменить» рядом с его именем.',
    ],
    uz: [
      'Xodim hisoblarini boshqarish',
      'Ism, elektron pochta yoki telefon bo‘yicha qidiring. Ma’lumotlarni yangilash uchun xodim yonidagi “Tahrirlash”ni bosing.',
    ],
  },
  permissions: {
    zh: ['设置员工权限', '先选团队成员，再勾选需要开放的功能。核对后点「保存权限」。'],
    en: [
      'Set staff permissions',
      'Choose a team member and select the tools they need. Review the changes, then select Save permissions.',
    ],
    ru: [
      'Настроить права сотрудников',
      'Выберите сотрудника и отметьте нужные функции. Проверьте изменения и нажмите «Сохранить права».',
    ],
    uz: [
      'Xodim ruxsatlarini sozlash',
      'Jamoa a’zosini tanlang va kerakli funksiyalarni belgilang. O‘zgarishlarni tekshirib, “Saqlash”ni bosing.',
    ],
  },
  testCustomers: {
    zh: ['管理测试客户', '在列表中查看测试账号。要新建账号，在列表下方填写姓名和邮箱。'],
    en: [
      'Manage test customers',
      'Review the test accounts in the list. To create one, enter a name and email below the list.',
    ],
    ru: [
      'Управлять тестовыми аккаунтами',
      'Проверьте список тестовых аккаунтов. Чтобы создать аккаунт, укажите имя и почту под списком.',
    ],
    uz: [
      'Sinov mijozlarini boshqarish',
      'Sinov hisoblarini ro‘yxatda ko‘ring. Yangi hisob yaratish uchun ro‘yxat ostiga ism va elektron pochta manzilini kiriting.',
    ],
  },
} as const satisfies Record<string, Record<Locale, readonly [string, string]>>

export type GuideTopic = keyof typeof guideTopics
