# 流水账库存同步

B2B 使用流水账 Supabase 的 `ledger.stock_summary()` 作为库存来源。同步按完整型号匹配，保留已有商品 ID、规格换算、图片和客户组。新增商品从库存资料读取系列、规格和客户组。只有一个明确的来源组时才自动设置商品客户组，其他商品可以在 B2B 管理界面分配到现有客户组。

一级和优等品合为一级，二级单独汇总。可卖箱数扣除预留及待装货。一级色号用流水账返回的可卖箱数，合计以对应等级可卖总量为上限。剩余箱数显示为「无色号」。B2B 按整箱销售，小数箱向下取整。二级库存和订单优先使用二级每箱面积，缺少二级规格时沿用商品换算系数。

## 执行

1. 将 `20261206000006_sync_ledger_inventory.sql` 应用到 B2B Supabase 项目。
2. 在服务端环境配置 `LEDGER_SUPABASE_URL`、`LEDGER_SUPABASE_ANON_KEY`、`LEDGER_INVENTORY_EMAIL`、`LEDGER_INVENTORY_PASSWORD`。流水账账号需要能读取成品库库存。
3. 在同一服务端环境配置 `B2B_SUPABASE_URL`、`B2B_SUPABASE_SERVICE_ROLE_KEY`。凭据放在服务器或本机私密环境中。
4. 在仓库目录运行 `node scripts/sync-ledger-inventory.mjs` 查看读取结果。首次发布前在测试环境验证分类、色号和可见范围。
5. 运行 `node scripts/sync-ledger-inventory.mjs --write` 发布这次库存。每次发布在一个事务内更新有变化的库存明细，并清理已从快照消失的明细。商品和客户可见配置继续复用。

生产环境的 Supabase Cron 每 5 分钟调用 `sync-ledger-inventory` Edge Function。函数凭据配置在 B2B Edge Function Secrets，调用令牌和 URL 配置在 Vault 的 `ledger_inventory_cron_token` 和 `ledger_inventory_sync_url`。流水账使用专用的只读销售板块账号。查看 `public.ledger_inventory_sync_state.fetched_at` 可确认最近一次成功更新，失败会保留上次成功的库存快照。订单发货和流水账出库目前仍是各自的流程，平台没有建立跨系统锁库存或自动生成流水账销售单。原有账户库存扣减触发器继续使用账户分配库存。
