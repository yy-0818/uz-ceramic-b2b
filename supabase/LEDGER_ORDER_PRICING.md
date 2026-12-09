# 账户价格表与类别计价

价格直接复用流水账的价格表及客户使用关系，平台继续使用已有客户分类、主账户和子账户目录。平台不维护另一套逐账户或逐商品编号的价格绑定。

## 查价路径

1. 下单选中具体子账户，使用已有 ERP UUID 读取该账户当前名称、分类和账户类型，并校验启停、登录范围及父子关系。
2. 按账户名称和账户类型定位流水账已有客户资料，读取 `customer_ptables` 的价格表指向。只在名称存在多条时，用现有客户分类消除歧义，不能唯一确认就保持空价。
3. 按所选等级、地区、塔什干计价日期找到有效价格表。
4. 使用平台商品已有的 `products.category` 查询 `ptable_prices.product` 对应类别列。例如 `12J`、`12JH`、`12R` 均属于“12哑光”分组，但分别读取各自类别列；`60P` 属于“600亮面”。分组用于展示，不代替类别代码。完整商品编号只用于商品、库存与订单身份，不参与定价。

同类别的新型号无需新增价格绑定。库存同步已从流水账系列字段带入产品类别；类别缺失时保留空价。

## 价格表页面

管理员在“账号管理”（`/admin/accounts`）展开客户后，可在子账号内查看对应价格表。页面显示塔什干当天生效的各等级和地区价格表，可切换价格种类。账号管理请求客户目录时一并读取流水账价格，展开价格表在页面内完成。旧链接 `/admin/prices` 跳转到账号管理。产品类别按流水账顺序排列，以跨列标题展示分组。价格页按乌兹别克斯坦中央银行最新生效的美元兑苏姆汇率显示苏姆/平方米，最多两位小数。换算统一使用当前公布汇率。汇率弹窗显示美元、卢布、人民币、欧元兑苏姆及央行公布的涨跌。

## 账号管理数据刷新

账号管理优先读取 B2B 的 `account_directory_cache`。UziERP 和流水账在相关事务提交后用 pg_net 通知 B2B，通知只触发对应来源的刷新。后台每五分钟核对三个来源，用于漏送通知后的补偿以及更新央行汇率。成功读取的来源单独刷新，来源失败时保留该来源上次成功的数据。只有数据变更才推送快照版本，打开的账号管理页通过 Supabase Realtime 更新列表。管理员的“同步客户关联”仍实时读取 ERP 并执行关联校验。订单报价仍走实时核价。

部署缓存时应用 `20261209000000_account_directory_cache.sql` 并部署 `uzi-erp-customers`。后台任务使用 Vault 中的 `account_directory_refresh_config`，保存目标 URL、项目公开 JWT 和专用调用令牌。Edge Function 的 `ACCOUNT_DIRECTORY_REFRESH_TOKEN` 应与 Vault 中的专用令牌一致。两个来源各在本项目的 Vault 配置 `b2b_account_directory_webhook`，格式相同，使用各自独立的令牌，与 B2B 的 `ACCOUNT_DIRECTORY_ERP_EVENT_TOKEN` 和 `ACCOUNT_DIRECTORY_LEDGER_EVENT_TOKEN` 对应。源项目的迁移各自维护触发器。

## 计价与历史

- 下单沿用流水账核价口径：标准货取开票部分，另存总价和现金部分；单位 USD/平方米，单价四位小数。
- 按塔什干当天取 `valid_from <= 当天` 的最新有效指向，未来调价不会提前使用。通用地区表优先，只有按地区定价时才需要精确填写出口地区。
- 类别带处理、特价时取对应种类；降级仅现金账户可用，取该客户二级表标准价。
- 箱数 × 数据库每箱面积 × 单价，逐行金额四舍五入两位后合计。二级沿用二级面积。
- 缺客户价格关系、缺类别、缺表或缺价格时保存 SQL NULL，允许提交；有空价行不显示完整订单金额，审核前必须补价。
- 网络、来源登录或读取错误阻止提交，不能伪装成无价。
- 提交时服务端重新查价，浏览器单价与快照不作为正式价格。切账户立即清空旧报价，迟到响应不能覆盖新账户。
- 保存原始报价快照：已有账户 ERP UUID、流水账客户 ID、产品类别、等级、价格种类、表编号、指向、生效日、单价、总价/现金组成及缺价原因。调价或后台改单价不会覆盖原快照。
- 原有 UZS/箱历史订单保持原口径；新单为 USD/平方米。流水币种须与订单一致。

## 服务接口

均使用 `POST /functions/v1/uzi-erp-customers`：

- `action: list` 或 `action: sync`，管理员传 `includePricing: true` 时在客户目录响应中附带价格表。价格来源读取失败时 `pricing` 为 `null`，仍返回客户资料。
- `action: price-config`：管理员或可信维护服务端读取已有账户目录、客户—价格表指向、类别清单和完整价格表。返回 `customers,ledger_customers,codes,assignments,tables,prices`。
- `action: quote`：真实用户提交 `accountId,subAccountId,items:[{product_id,boxes,stock_level,color_code}],country?`。类别和面积由数据库提供，客户资料由外部目录提供。
- `action: create-order`：相同参数加 `remark?`，重新查价后在本地事务内写入订单与快照。

旧 `save-price-links` 已停用，平台不再访问旧价格绑定表。旧表保留供追溯，新迁移撤销其服务角色访问和保存权限。

数据库在正式下单事务内再校验 ERP UUID、当前类别、面积、商品可见权限及报价时间，防止资料变化后使用旧报价。客户无法查询别人的价格；测试客户不接真实价格；维护凭据不能冒充客户提交订单。

## 发布与验证

本次修正需应用 `20261208000005_price_by_category.sql`，再部署 `uzi-erp-customers` 和更新前端。原迁移 `20261208000004` 已远端执行，保留为历史记录。流水账系统不需要改动。

服务端继续使用 `LEDGER_SUPABASE_URL`、`LEDGER_SUPABASE_ANON_KEY`，以及 `LEDGER_PRICING_EMAIL/PASSWORD` 或现有 `LEDGER_INVENTORY_EMAIL/PASSWORD`。来源账号只需读取 `customers,price_products,customer_ptables,ptables,ptable_prices`，查价不读取流水账商品编号清单。凭据只保存在服务端。

```sh
npm test
npm run build
node scripts/verify-ledger-pricing.mjs --verify
```

核验脚本只读获取真实价格表，针对每个已有账户的等级/地区、所有类别和价格种类，与本机流水账当前 `checkLine/ptAt` 源码独立比较；输出仅有数量、类别示例与结论，不写入绑定或订单。CI 使用注明来源的固定参考。数据库测试覆盖无绑定下单、平方米金额、空价、历史金额、类别变化回滚与权限。
