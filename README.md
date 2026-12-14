# ZP · B2B

**简体中文** | [English](README.en.md)

面向乌兹别克斯坦 ZP 工厂的陶瓷 B2B 下单平台，覆盖客户商品浏览、整箱下单、财务记账和仓库发货。客户资料、库存和账户价格统一读取流水账系统。

## 功能概览

- **商品与库存**：按分类、型号、等级和色号浏览商品，整箱选购并换算平方米；支持多图轮播、按需加载、原图查看和批量图片导入。
- **铺贴与展厅**：从商品图片中分割瓷砖纹面，在铺贴预览和 Three.js 三维展厅中查看效果。
- **每日入库与资金**：按客户权限查看每日入库明细、账户原币余额和分类授信。
- **客户与账户**：读取流水账客户目录，显式同步平台身份关联；管理客户邀请、登录邮箱、密码和库存可见范围。
- **账户计价**：按所选具体账户、商品类别、等级和地区实时查询流水账价格；提交时服务端重新核价，订单保存客户与报价快照。
- **订单处理**：客户下单、管理员代下单、附件上传、记账前补价、财务记账、仓库发货和状态审计。
- **聊天与通知**：客户会话、后台客服工作区、订单卡片、消息未读数及通知中心。
- **账号管理**：超级管理员可维护员工与测试客户账号；测试客户使用模拟商品和结算流程，不创建真实订单。
- **界面与运维**：俄语 / 乌兹别克语 / 中文 / 英语、主题切换、移动端适配、PWA Service Worker 和可选 Sentry 错误监控。

当前尚未实现向 ERP 推送订单、自动生成流水账销售单或跨系统锁库存。B2B 发货与流水账出库仍是独立流程。

## 技术栈

| 层次 | 实现 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite 5、Vue Router 4、Vue composables |
| 界面 | Tailwind CSS、Radix Vue、自有 UI 组件、Lucide 图标、Three.js |
| 国际化 | `src/lib/i18n.ts` 轻量查表运行时，支持 `ru` / `uz` / `zh` / `en` |
| 后端 | Supabase PostgreSQL、Auth、RLS、Storage、Realtime、Edge Functions |
| 外部来源 | 流水账客户目录、库存与价格、乌兹别克斯坦央行汇率 |
| 验证 | Vitest、Vue Test Utils、PGlite、Playwright、Python 图片流程测试 |

## 本地开发

建议使用 **Node.js 24**（与 CI 一致）及 npm。部署数据库或 Edge Functions 时还需要 Supabase CLI；本地图片处理需要 Python 3 和 Pillow。

```sh
npm ci
cp -n .env.example .env.local
```

编辑 `.env.local`，填写开发环境配置：

| 变量 | 用途 |
| --- | --- |
| `VITE_SUPABASE_URL` | B2B Supabase 项目地址，必填 |
| `VITE_SUPABASE_ANON_KEY` | B2B 项目公开 anon key，必填 |
| `VITE_SUPABASE_FUNCTIONS_URL` | `https://<project-ref>.supabase.co/functions/v1`；邀请、账号管理、客户目录、报价及正式下单等功能需要 |
| `VITE_SENTRY_DSN` | 可选；留空关闭 Sentry |
| `VITE_SENTRY_ENVIRONMENT` | 可选；监控环境名称 |
| `VITE_SENTRY_RELEASE` | 可选；监控版本标识 |

所有 `VITE_*` 值会进入浏览器构建产物，只能填写可公开的前端配置。服务角色密钥、流水账凭据和定时任务令牌应保存在服务端或 Supabase Secrets 中。

```sh
npm run dev
```

默认地址为 `http://localhost:5173`。完整业务流程需要已完成迁移、Edge Functions 部署及来源配置的 B2B 开发项目；只启动 Vite 不会自动初始化数据库或外部数据。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run type-check` | TypeScript / Vue 类型检查 |
| `npm test` | 运行单元、组件及数据库逻辑测试 |
| `npm run test:watch` | 监听模式运行 Vitest |
| `npm run build` | 类型检查并构建到 `dist/` |
| `npm run preview` | 本地预览构建产物 |
| `npm run lint:check` | ESLint 检查，允许既有警告 |
| `npm run format:check:changed` | 检查变更源文件格式，范围由 `FORMAT_BASE_REF` 指定或按脚本默认规则确定 |
| `npm run i18n:check` | 检查翻译键覆盖并生成缺失报告 |
| `npm run e2e` | 运行 Playwright 浏览器测试 |
| `npm run e2e:ui` | 打开 Playwright 交互界面 |
| `npm run test:images:local` | 运行本地 Python 图片流程测试 |

首次运行完整浏览器测试时，分别安装 Chromium 和 WebKit。

```sh
npm run e2e:install
npx playwright install webkit
npm run e2e
```

`mobile-safari` 项目使用 WebKit，只运行 CI 的 Chromium 用例可用 `npm run e2e:ci`。Playwright 默认在专用的 4174 端口启动本地服务，避免误连其他开发进程；可用 `E2E_PORT` 或 `E2E_BASE_URL` 覆盖，服务启动配置见 `playwright.config.ts`。

GitHub Actions 包含类型检查、Vitest、Lint、变更文件格式、图片流程、构建、迁移顺序和浏览器测试；翻译覆盖与依赖审计也会生成检查结果。Lint 和翻译治理约定见 [Lint 文档](docs/LINTING.md) 与 [翻译待办](docs/I18N_TRANSLATION_BACKLOG.md)。

## 角色与入口

当前业务入口以路由守卫和数据库权限为准：

| 角色 | 首页与主要权限 |
| --- | --- |
| 管理员 `admin` | `/admin/products`；商品、库存分配、账号管理、代下单、财务、仓库、客服与通知 |
| 超级管理员 | `admin` 且 `is_super_admin=true`；额外访问 `/settings/staff` 和 `/settings/test-customers` |
| 客户 `customer` / `fin_customer` | `/catalog`；每日入库、账户资金、结算、自己的订单、聊天、通知与设置 |
| 访客 `guest` | `/guest/products`；受限商品浏览 |
| 测试客户 `test_customer` | `/catalog`；模拟商品与结算，不接真实价格、不写真实订单 |

`checker`、`finance`、`warehouse` 是历史角色，不再作为当前独立业务入口。旧地址 `/admin/staff` 跳转至 `/settings/staff`，`/admin/prices` 与 `/admin/accounts/import` 跳转至 `/admin/accounts`。

管理员和正式客户可访问每日入库 `/receipts` 和账户资金 `/finance/balances`。旧审核入口 `/audit` 跳转至 `/orders`。

公共页面包括 `/login`、`/forgot-password`、`/reset-password` 和 `/customer-invite`。未登录访问业务页面会跳转登录并保留合法的站内目标地址。

## 关键业务约定

### 客户身份与目录

- 流水账是客户名称、税号、类别、账户类型和启停状态的来源；B2B 保存由流水账数字 ID 编码的稳定 UUID、登录绑定、库存权限和历史关联。
- 管理员“同步客户关联”才会整理本地身份；普通刷新不改变登录授权。有登录绑定的客户组重组会经过额外校验。
- 账号管理读取目录缓存，通过来源事件、后台补偿刷新和 Realtime 更新。正式报价及下单仍实时校验来源资料。
- 账户类型为 `1_public` / `2_cash` / `3_export`，订单明确记录父账户及所选子账户。

### 库存与可见范围

- 流水账 `ledger.stock_summary()` 提供库存（与客户目录和价格表共用服务端配置 `B2B_LEDGER_SUPABASE_URL`、`B2B_LEDGER_SUPABASE_ANON_KEY`、`B2B_LEDGER_INVENTORY_EMAIL` 和 `B2B_LEDGER_INVENTORY_PASSWORD`），按完整型号匹配；同步保留商品 ID、图片及已有客户组配置。
- 一级与优等品汇总为一级，二级独立计算；扣除预留和待装货后按整箱销售。
- 流水账 StockShare 按客户类别、型号和等级分配可见库存。手动分配可补充未匹配的型号，不能扩大已有等级权限。每日入库也按授权范围显示。
- 定时同步每五分钟执行，失败保留上次成功快照。若流水账未返回共享规则，库存仍可更新，分配权限保持不变。B2B 发货仍使用既有账户分配库存扣减逻辑。

### 价格与订单

- 目录不展示统一单价；选择具体账户后，按流水账价格表和商品类别核价。
- 新订单按 **USD/平方米** 计价：箱数 × 对应等级每箱面积 × 单价，逐行金额四舍五入两位后合计。旧 UZS/箱订单保留原口径。
- 缺价可提交为待报价；存在空价行时不展示完整订单金额，记账前必须补齐。来源读取故障会阻止提交。
- 服务端重新核价并保存原始报价快照，后续来源改名、调价或后台补价不覆盖历史快照。
- 分类可用授信扣除平台尚未发货的有效订单金额。金额无法确定时，剩余额度未知。超额本身不阻止提交。

```text
pending ──► accounted ──► shipped
   └──────► cancelled
```

新订单提交后直接待记账。历史 `audited` 订单和 `pending` 订单均可记账或取消。已记账订单只能发货。发货时扣减账户分配库存，状态变更写入 `order_status_log`。详见[订单状态迁移](supabase/migrations/20261211000000_remove_order_review.sql)。

## 部署

### 数据库与外部来源

迁移位于 `supabase/migrations/`，包括早期四位序号和后续时间戳版本。部署必须检查并应用全部尚未执行的迁移；仅执行 `0001_init.sql` 和 `0002_orders.sql` 无法支持当前应用。

先确认目标项目并将其引用 ID 设为环境变量 `B2B_PROJECT_REF`。

```sh
supabase login
supabase link --project-ref "$B2B_PROJECT_REF"
supabase db push --dry-run
supabase db push
```

仓库配置包含现有项目 ID；使用其他环境时先核对目标项目。历史迁移包含演示数据和指定员工迁移，`20261208000001_staff_access.sql` 还会校验指定超级管理员；全新项目应先审阅这些前提并制定初始化方案。开发数据重置是独立维护操作，不属于常规启动步骤。

接入步骤分别见 [流水账库存同步](docs/LEDGER_INVENTORY_SYNC.md) 和 [账户价格与目录缓存](supabase/LEDGER_ORDER_PRICING.md)。

### Edge Functions

当前函数配置见 `supabase/config.toml`：

| 函数 | 用途 | `verify_jwt` |
| --- | --- | --- |
| `complete-invite` | 未登录客户完成邀请 | `false` |
| `bind-customer-email` | 管理员绑定客户邮箱 | `true` |
| `reset-customer-password` | 管理员重置客户密码 | `true` |
| `create-staff-user` | 创建员工、访客及测试客户账号 | `true` |
| `reset-staff-password` | 重置员工及测试客户密码 | `true` |
| `change-own-password` | 登录用户修改自己的密码 | `true` |
| `uzi-erp-customers` | 客户目录、身份同步、缓存刷新、资金、每日入库、报价与下单 | `true` |
| `sync-ledger-inventory` | 定时同步流水账库存和 StockShare 权限 | `false` |

```sh
supabase functions deploy
# 单独部署匿名邀请入口时显式关闭网关 JWT 校验
supabase functions deploy complete-invite --no-verify-jwt
# 库存入口通过专用请求头令牌校验
supabase functions deploy sync-ledger-inventory --no-verify-jwt
```

`complete-invite` 在函数内校验来源与一次性邀请凭证；`sync-ledger-inventory` 校验 `x-ledger-inventory-token`。其余函数除网关验证外还执行自身身份与权限检查。部署时同时核对 `supabase/functions/_shared/staff-origin.ts` 中的站点来源规则、外部来源 Secrets、Cron 和 Vault 配置。

### 前端与登录回调

Vercel 配置已在 `vercel.json` 中声明：构建命令为 `npm run build`，输出目录为 `dist`，业务路径重写到 `index.html`。导入仓库后配置对应环境的 `VITE_*` 值，再发布前端；环境变量变更需要重新构建。

Supabase Authentication 的 Site URL 应指向实际前端域名，Redirect URLs 至少包含生产和开发环境的 `/reset-password` 地址。邮件模板与回调说明见 [账号与密码文档](docs/STAFF_ACCOUNTS_AND_PASSWORDS.md)；该文档中的历史员工角色与入口以本 README 和当前代码为准。

## 目录结构

```text
src/
├── assets/             # 全局样式与 Tailwind 入口
├── components/         # UI、商品图库、铺贴预览、三维展厅与聊天组件
├── composables/        # 认证、目录、购物车、订单等业务逻辑
│   └── chat/           # 聊天缓存、会话查询、消息与实时订阅
├── directives/         # 权限指令
├── lib/                # Supabase、国际化、计价、图片及监控工具
├── locales/            # ru / uz / zh / en 翻译
├── router/             # 路由、权限守卫与角色首页
├── types/              # 数据库及业务类型
└── views/              # 客户、后台、认证、财务、仓库与设置页面
    └── customer/
        ├── catalog/    # 商品目录库存、规格与购物车弹窗
        └── checkout/   # 结算账户、附件、库存校验与摘要
supabase/
├── migrations/         # 数据库版本、RPC、RLS 和触发器
└── functions/          # Edge Functions 及共享服务端逻辑
scripts/                # 图片处理、库存同步、计价核验及维护脚本
tests/                  # Vitest 测试
tests-e2e/              # Playwright 浏览器测试
docs/                   # 专题说明和操作记录
```

## 专题文档

- [流水账库存同步](docs/LEDGER_INVENTORY_SYNC.md)
- [账户价格、订单计价与目录缓存](supabase/LEDGER_ORDER_PRICING.md)
- [商品图片处理、批量导入与图库](docs/PRODUCT_IMAGE_WORKFLOW.md)
- [员工账号与密码恢复](docs/STAFF_ACCOUNTS_AND_PASSWORDS.md)
- [导航、返回逻辑与页面缓存](docs/ROUTING_AND_CACHE.md)（历史角色与路径以当前路由代码为准）
- [Lint 使用与治理](docs/LINTING.md)
- [翻译覆盖待办](docs/I18N_TRANSLATION_BACKLOG.md)
