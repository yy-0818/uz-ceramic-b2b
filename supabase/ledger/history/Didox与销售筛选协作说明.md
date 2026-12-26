# 流水账协作请求｜历史销售单携带 Didox 摘要与表头筛选

建议分两次交付。第一步只扩展历史销售单的返回值，第二步解决跨页筛选。均只读，不回写销售单、发票、库存、审批或账务，不扩大客户授权范围。

## P0　历史销售单直接返回签收摘要

沿用 ledger.b2b_history_v1(p_ids, p_mode, p_start, p_end, p_query, p_page, p_prices) 的参数、权限、排序及 rows、more 等返回结构。优先处理 p_mode = 'sales'。以下为单行节选，示例数据为虚构值，原有字段均保留。

```json
{
  "kind": "sale",
  "customer": 123,
  "doc": "XSCK-DEMO-001",
  "didoxApplicable": true,
  "didox": { "status": "signing", "active": 2, "signed": 1 }
}
```

| 情况 | didoxApplicable | didox |
|---|---|---|
| 两张有效票，全部签署 | true | {"status":"signed","active":2,"signed":2} |
| 两张有效票，已签一张，另一张待签 | true | {"status":"signing","active":2,"signed":1} |
| 公账未开票，确认处于开票中 | true | {"status":"invoicing","active":0,"signed":0} |
| 只有拒签票，无当前有效票 | true | {"status":"rejected","active":0,"signed":0} |
| 只有作废票，无当前有效票 | true | {"status":"void","active":0,"signed":0} |
| 允许展示历史行，但无法安全判定签收 | true | {"status":"unknown","active":0,"signed":0} |
| 差价、现金美金、出口美金或退货 | false | 不返回此对象 |

- **缺少 didox 字段表示旧接口**。适用但无法判断时务必返回明确的 unknown 对象。避免用 SQL NULL 表示待核，jsonb_strip_nulls 会移除该字段，造成重复查询。
- active、signed 是整数，0 ≤ signed ≤ active ≤ 2000。仅当 active > 0 且 signed = active 时为 signed。新票待签、旧票已签时按新票算。补票、合开、重开、旧票和有效票沿用 ledger.b2b_doc_invoices 规则。reissued 可表示已重开，但不能用历史重开标记覆盖当前票的实际签收进度。多种未解决状态无法归类时返回 unknown。
- 不要仅使用 b2b_invoice_state 的简化状态，避免丢失拒签、作废及张数。混合商品与差价明细的单据不能因其中一行差价被整单排除。
- 客户停用、跨经销商改单、同一经销商换主体、税号缺失或不匹配等沿用现有授权及 b2b_fulfillment_v2 的保护规则。原本不可见的行不返回；历史行可见但履约受限时不返回真实票数或关联信息。不要通过状态筛选泄露受限数据。价格权限与签收摘要独立，不返回发票号码、税号、票面金额或原始明细。
- 普通列表先完成现有授权、搜索、排序和分页，保留第 26 条判断 more，仅对前 25 条适用单据按客户和单据键去重、集合关联发票并聚合。先汇总再回连，避免多发票乘多商品导致金额翻倍。不要在数据库循环调用完整履约接口。可参照 20261221_1303 历史接口及 20261225_2125 履约 SQL 的映射逻辑。详情仍走原履约接口。

## P1　跨页筛选和排序在流水账完成

建议新增独立只读 RPC ledger.b2b_sales_grid_v1，沿用历史查询授权参数，增加 p_filters jsonb、p_sort text、p_desc boolean。以下为建议契约，双方确认后再接入。不要复用财务 posted 模式，它要求单客户和价格权限。

```json
{
  "p_ids": [123],
  "p_mode": "both",
  "p_start": "2026-12-01",
  "p_end": "2026-12-25",
  "p_query": "",
  "p_page": 1,
  "p_prices": false,
  "p_filters": {"invoice":"signing","model":"A60","grade":"L1"},
  "p_sort": "boxes",
  "p_desc": true
}
```

1. p_ids、p_prices 由 TilePort 服务端按登录身份核定。p_mode 仅允许 both、sales、returns。返回统一的 rows 和 more，每页 25 组，沿用 P0 行结构。无条件时按日期降序、单号降序、客户和类型稳定排序。
2. 筛选和排序仅允许 doc、invoice、day、name、model、grade、color、spec、boxes、sqm、price、usd、rate、plate。禁止拼接未校验 SQL。无显价权必须拒绝价格、金额、汇率筛选和排序，避免侧推。
3. 多条件取交集，商品条件必须命中同一明细。文本忽略大小写做字面包含，等级兼容 L1 和 1级，数量金额按数值、日期按业务日比较。invoice 用 P0 状态码，另加 not_applicable。待核与不适用分开。
4. 先授权及普通条件过滤，再在需要按签收筛选或排序时对候选单据集合计算摘要，最后分页。不能先分页再筛选。明细列排序沿用 TilePort 逐行排序后合并相邻同单行的规则，增加稳定明细键兜底；若改为整单排序，请先确认排序口径。空值末尾。多页不得丢行、重复或改变原单金额。
5. 先提供脱敏响应样例和接口版本。TilePort 将另行接入分页及筛选参数。旧接口继续保留，方便回退。

## 联调验收

- 同一授权范围、同一日期、同一查询条件下，比较变更前后行数、单号、商品数量及金额。用已签、部分签、拒签、作废、重开、无票、税号异常、差价、混合明细及跨经销商样例与详情逐项比对。
- P0 首屏所有适用行都有摘要时，列表不再调用逐单履约查询。P1 选择待签、型号或数量排序时，只请求目标页，检查第 2 页以后的命中和无价格权限账号。
- 请提供脱敏测试结果，包括首屏、跨页筛选和大客户查询的耗时、返回行数与执行计划摘要。无需提供生产密钥、真实客户资料或发票原文。
