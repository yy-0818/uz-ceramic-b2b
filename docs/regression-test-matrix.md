# 验证矩阵与测量记录

2026-12-15，本机 Node 25.9.0。基线 52 文件 340 项 Vitest 全部通过。没有生产发布、真实客户下单或发货。

|命令及范围|结果|解释|
|---|---|---|
|npm run type-check|通过|vue-tsc 检查前端，tsconfig 不包含 Deno Edge 入口|
|npm run lint|通过|最终无 ESLint 报错或警告|
|npm test|54 文件 350 项通过|高并发运行时部分测试超时，使用 --maxWorkers=2 重跑通过。包括 PGlite、库存组单独定价、购物车、报价、附件单项恢复、订单分页、聊天窗口合并和通知并发。Node 提示未配置 localstorage-file，相关测试使用模拟存储。|
|npm run build|通过，3.52 秒|有两个大于 500 kB 的 JS 分包|
|npm run i18n:check|通过|zh、ru、uz、en 每套 1033 键一致|
|npm run test:images:local|4 项通过|本地 Python 图片流程|
|tests/ledgerPricingDatabase.test.ts|9 项通过，包含迁移集成场景|装入实际函数，使用简化表和模拟角色。覆盖待报价预占、拒绝空价记账且不产生应收、旧触发器、共享和手动同池预占、取消、等级隔离、自动应收、跨行回滚、请求重放、查单隔离、流水冲突。|
|tests/orderWorkflowDatabase.test.ts|Vitest 内通过|合法状态、旧 audited、终态、缺价和日志。与库存用例分别运行。|
|真实 Supabase、后台开单、真机和远端 CI|未执行|只读查看 B2B 视图列、缓存价表、指定商品库存和授权，未操作真实订单。无本机 Deno，未启动 Edge Runtime。未测外部服务、云端策略组合、并发连接和真机 GPU。|

## 浏览器复现

最后一次完整重跑共 161 项，Chromium 97 项通过、1 项跳过，mobile-safari（WebKit 模拟 iPhone 13）63 项通过，合计 160 通过、1 跳过、0 失败，耗时 1.5 分钟。覆盖工地价切换、余额估算、缺汇率及待报价提交。

```sh
unset E2E_FULL_FLOW E2E_BASE_URL
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-only npx playwright test --project=chromium --project=mobile-safari --workers=3
```

真实登录用例 order-flow.spec.ts 保持默认跳过。其余为本地 UI、路由守卫或 Mock 用例。结算覆盖库存下降、核价请求失败、缺价响应、报价变化重确认、请求编号及跳转。仓库确认前不发送变更，确认后移除待发货行。覆盖部分语言、主题、登录、图片、静态铺贴、3D 展厅、通知和账号切换。

中间运行曾出现并行编译下 Vitest 超时、布局 Mock 缺少报价、开发服务器重新导航引起两个 Chromium 断言失败。保持原超时和断言，补充真实形状的报价 Mock，停止源码变动后重跑。CI 原双引擎任务加入订单工作流和采购回归筛选；未向远端推送。

## 性能样本

- dist/index.html 引用入口 JS 713.57 kB（gzip 233.83）和 CSS 100.29 kB（gzip 19.72）。Three.js 分包 535.19 kB（gzip 132.77），仓库页面 JS 5.72 kB，历史列表 JS 8.82 kB。实际首屏还取决于路由和缓存，未测真实流量、显存或长期泄漏。
- Chromium、本地 Vite 开发模式、每次新页面、Mock 单订单。仓库页从导航至首次可见订单，390 px 改前 122 ms / 100 个资源，改后 136 ms / 102 个资源；1440 px 改前 127 ms / 100 个资源，改后 123 ms / 102 个资源。均为单次样本，包含开发模块请求，不能据此判断生产性能提升。320×568、360×640、375×667、390×844、393×852、768×1024、1440×900 的文档宽度均等于视口宽度。
- PGlite 内存库模拟 1 万订单，created_at 降序索引，仅取 id、created_at，时间戳每行相差一秒。预热后 10 次中位数，全取 10000 行 20.12 ms、JSON 860001 字符；双键首批 51 行 0.26 ms、4387 字符。实际页面显示 50 行，以第 51 行判断下一页。真实列表仍关联明细，未测真实联表、网络和 RLS 成本。
- 同一简化库运行实际 record_order_entry，首次 5.71 ms，10 次同号重放中位数 0.77 ms。无跨连接压测，未测同步竞争、生产数据库吞吐或请求去重比例。

## 上线前剩余验证

在获批的隔离项目完整重放迁移，核验各角色 RLS、Storage、Edge、旧客户端、管理员代下单、网络中断恢复、同号并行、跨标签切换、订单与库存同步交错、附件上传中刷新、会话 A/B 迟到响应及历史窗口外消息。复查真实设备字体、键盘、横竖屏、读屏、3D 反复开关资源释放。发布顺序、核对 SQL 和恢复路径见 [库存手册](order-inventory-consistency.md)。
