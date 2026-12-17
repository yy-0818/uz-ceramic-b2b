# TilePort 订单接入流水账

## 启用顺序

1. 流水账应用 sql/20261217_2140_平台订单接收与转单.sql，发布包含平台订单入口的网页。为推送创建独立 Auth 账号，仅将用户 UUID 写入 ledger.b2b_senders(user_id)，不要授予员工、库存或财务权限。库存同步沿用具有 b2b:stock 的只读账号。员工需要 sorder:view 和 sorder:add。
2. 在 TilePort 应用 20261218000000_order_bridge 和 20261218000001_order_dispatch。依赖 Vault、pg_net 和 pg_cron。先保持 ledger_order_parents 为空。
3. 部署 sync-ledger-inventory 并同步更新本地库存同步脚本。核对 b2b_stock_snapshot 和 sync_order_inventory 成功，包括空 receipts 对象。开始投递后旧写入程序会被拒绝。
4. 部署 dispatch-ledger-orders，配置 B2B_LEDGER_SUPABASE_URL、B2B_LEDGER_SUPABASE_ANON_KEY、LEDGER_ORDER_EMAIL、LEDGER_ORDER_PASSWORD、LEDGER_ORDER_TOKEN。最后一个使用至少 32 字节随机密钥。Vault 中 ledger_order_token 存相同值，ledger_order_url 存本项目该函数的 HTTPS 完整地址。禁止将密钥放进浏览器或版本库。
5. 在独立测试环境验收后，逐个将正式主账户 UUID 加入 public.ledger_order_parents(parent_id)。只登记新增订单，历史订单不会自动补推。移除名单只停止登记新单，已登记的仍继续处理。

## 验收与故障恢复

在 B2B 根目录运行 BRIDGE_UI=1 node scripts/verify-order-bridge.mjs ../ledger/- 。需要已安装 Chromium。省略 BRIDGE_UI 可只跑数据库与派发逻辑。测试使用 PGlite、模拟身份及库存视图、调度和 HTTP 适配器，不能覆盖真实网络、跨连接锁竞争和实际账号权限。上线前用独立环境两个员工并行确认同一订单，确认仅生成一个 XSDD 号，核对真实库存同步日志、分仓行、价格和现金账户。

主客户和授权免审子客户直接就绪。其他子客户先 waiting，通过后 ready，拒绝或推送前取消为 cancelled。事务提交后唤醒，定时任务每分钟补扫。sending 租约 90 秒，重投沿用同一订单 ID 和快照。received 表示已投递，在流水账销售订单页点击平台订单，核价分仓后确认。页面每 30 秒刷新待接数量。未核价、缺少价格表、价格不一致、仓位不足时停止转单。人工核价和异常单须单独核实，不能直接另开一张单绕过关联。

查看 public.order_sync_outbox 的 order_id、state、attempts、retry_at、last_error 和 ledger_no。长期 ready 先排查 Vault、定时任务、Edge 日志及登录凭据。缺少映射或累计十次投递失败会标记 failed 并通知管理员。修复后由服务端执行 select public.retry_ledger_order('订单UUID'::uuid)。已投递快照不允许修改，丢回执应按同一 ID 重投。不要手工删除队列或清除占用。

接单不扣实物。生成销售订单后，流水账按原规则占用。TilePort 继续计算原本地占用，直到下一次同一快照的可用库存和交接回执原子落库，变为 converted。若长期 received，按 UUID 查 ledger.b2b_orders.order_no，再核对库存同步。回执缺失、仓位明细与本地占用不符或快照倒退时应核对源数据，禁止强行释放。投递后本地取消受限，改单、作废及后续发运状态回传不在本阶段范围。
