# TilePort · ZP B2B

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
- **工作台与复购**：找砖时可筛选有实拍图的型号，从已有平台订单创建采购草稿，也可分享报价和展厅效果。
- **离线通知**：支持 Web Push 的设备可订阅通知并发送测试消息。

平台可按客户范围向流水账推送订单。收到接收回执后，仍需流水账员工核价、分仓并确认转单。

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

| 角色 | 常用入口 |
| --- | --- |
| 正式客户 `customer` / `fin_customer` | 工作台 `/workspace`、采购 `/purchase`、销售 `/sales`、目录 `/catalog`、价格表 `/prices`、订单 `/orders`、账户资金 `/finance/balances` |
| 管理员 `admin` | 按授权使用商品管理 `/admin/products`、库存分配 `/admin/assign`、账户管理 `/admin/accounts`、代下单、订单、财务 `/finance` 和客服 `/chat` |
| 超级管理员 | 另可进入权限设置 `/settings/permissions`、员工管理 `/settings/staff` 和测试客户管理 `/settings/test-customers` |
| 访客 `guest` | 按授权浏览商品与库存 |
| 测试客户 `test_customer` | 商品目录与模拟结算，不创建真实订单 |

管理员和正式客户可在本机选择有权访问的工作台或商品目录作为登录首页。分享报价 `/offer` 和展厅 `/showroom/view` 可公开访问。旧入口 `/audit` 和 `/warehouse` 均跳转至 `/orders`。具体限制见[路由守卫](src/router/index.ts)和[员工权限](src/lib/staffPermissions.ts)。

## 关键业务约定

### AI 客服功能引导

在客服浮窗或工作台打开置顶的 AI 智能客服，选择「全部功能」，也可从顶部搜索进入引导。试着问「第一次下单怎么操作」「订单从哪看」或在浮窗问「这个页面怎么用」。引导按当前账号可用菜单显示操作说明和站内入口。下单仍需本人核对、提交。

已识别的功能引导在浏览器本地处理，不占用模型调用次数，不读取财务数据。子账号默认可查已授权范围内的非预留库存，预留库存需要单独授权。两个入口分别检查权限。

### 客户身份与库存

- 流水账维护客户名称、税号、类别、账户类型和启停状态。平台保存登录绑定、库存权限及历史关联。目录刷新不会自动创建登录凭据。
- 库存同步读取流水账 `b2b_stock_snapshot`，按完整型号匹配商品，结合 StockShare 共享规则和预留信息更新库存。排查客户看不到商品时，先核对客户组、型号和等级授权。
- 管理员和正式客户可按权限查看库存 `/inventory`、每日入库 `/receipts` 和展厅 `/showroom`。

### 从报价到履约

1. **选账户并核价**。选择具体账户（`1_public`、`2_cash` 或 `3_export`），提交时服务端重新核价并保存快照。美元每平方米计价的订单按箱数 × 对应等级每箱面积 × 单价计算，逐行四舍五入到两位小数再求和。历史苏姆每箱订单保留原口径。
2. **处理缺价与审批**。缺价行需后续补价，来源读取故障会阻止提交。需审核的子账号订单由主账号批准后才可投递，免审订单跳过该步骤。
3. **按范围推送**。超级管理员可在「账户 → 订单推送」中关闭推送、指定主账户或选择全部正式客户。排除名单优先，开启后不会补推关闭期间未登记的订单。
4. **跟踪履约**。列表展示平台订单状态，销售单和 Didox 明细在 `/orders/:id` 查看。队列中的 `received` 仅代表流水账已接收，Didox 已签也不能作为结清依据。
5. **排查异常**。按订单 ID 查询 `order_sync_outbox` 的状态、重试次数和最近错误。按[订单接入与恢复指南](docs/order-bridge.md)处理，保留原订单 ID、队列记录和库存占用。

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

库存、目录与价格查询共用服务端配置 `B2B_LEDGER_SUPABASE_URL`、`B2B_LEDGER_SUPABASE_ANON_KEY`、`B2B_LEDGER_INVENTORY_EMAIL` 和 `B2B_LEDGER_INVENTORY_PASSWORD`。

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
| `sync-ledger-inventory` | 同步库存、预留和 StockShare 权限 | `true` |
| `dispatch-ledger-orders` | 向流水账投递队列中的订单 | `false` |
| `tileport-ai-chat` | AI 智能客服在工作台和浮窗的默认会话列表中置顶。正式客户按授权范围查询，白名单测试客户沿用独立入口。有聊天及目录或库存权限的非文员管理员只能查库存和咨询，其他已获聊天权限的员工只能咨询通用选砖问题。每个账号每分钟 12 次、滚动 24 小时 150 次 | `true` |
| `web-push` | 设备离线通知 | `false` |

```sh
supabase functions deploy
```

部署时沿用[项目配置](supabase/config.toml)中的网关校验设置。

- 库存同步需要网关 JWT，且请求头 `x-ledger-inventory-token` 必须匹配 `LEDGER_INVENTORY_CRON_TOKEN`。请勿给该函数添加 `--no-verify-jwt`。
- 订单投递校验请求头 `x-order-token` 与 `LEDGER_ORDER_TOKEN`。按[订单接入指南](docs/order-bridge.md)配置独立发送账号、Vault 和 Cron，再启用推送。
- 邀请入口校验来源与一次性凭证。离线推送需配置推送密钥和 `PUSH_WORKER_TOKEN`。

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
