# UziERP 客户数据同步

B2B 后台的“客户档案库导入”页可以从 UziERP 拉取客户资料，预览后再导入到本项目的 `accounts`。数据源是 UziERP 合同模块的 `public.contract_customers`，而不是 ERP 的通用 `customers` 表：前者有原 Excel 导入所需的类别、税号、账户等级和启停状态。

字段映射如下：

| UziERP `contract_customers` | B2B `accounts`        | 规则                                            |
| --------------------------- | --------------------- | ----------------------------------------------- |
| `id`                        | `uzi_erp_customer_id` | 稳定关联键，重复同步按此 ID 更新                |
| `category`                  | 父账户 `account_name` | 按类别创建或复用父账户                          |
| `customer_name`             | 子账户 `account_name` | ERP 客户名称                                    |
| `tax_number`                | 子账户 `inn`          | `无`、`-`、`0` 转为 B2B 的空税号占位            |
| `account_level`             | 子账户 `account_type` | 1/2/3 映射为 `1_public` / `2_cash` / `3_export` |
| `is_active`                 | 子账户 `status`       | true → active，false → inactive                 |

这是单向客户主数据同步：ERP 中已停用的客户会在 B2B 标记为停用；ERP 中已不存在的记录不会被自动删除。B2B 的登录用户、余额、库存权限、银行及合同法律信息仍由 B2B 维护。同步客户不会自动创建客户登录账号。

## 部署

1. 在 B2B Supabase 项目执行 `supabase/migrations/20261205000000_uzi_erp_customer_sync.sql`。
2. 在 **B2B Supabase 项目**的 Edge Function Secrets 中设置：
   - `UZI_ERP_SUPABASE_URL`：UziERP Supabase 项目 URL。
   - `UZI_ERP_SUPABASE_SERVICE_ROLE_KEY`：UziERP 项目的服务端密钥。
3. 部署函数：`supabase functions deploy uzi-erp-customers`。函数只允许已登录的 B2B 管理员调用，并且只查询 `contract_customers` 的六个映射字段；ERP 密钥不会发送到浏览器。
4. B2B 管理员打开“客户档案库导入”，点击“从 UziERP 同步”，检查预览，再确认导入。

ERP 的 service role key 拥有 ERP 项目级别的高权限，只能保存在 B2B Edge Function Secrets，不能放进 `VITE_` 环境变量、前端代码或仓库。生产环境建议再为跨项目同步提供一个只读、限字段的 ERP 服务端接口，以进一步缩小该密钥的权限范围。

首次同步时，未关联 ERP ID 的现有 B2B 子账户会按“父类别 + 客户名称”尝试关联，以避免重复创建。若同名账户已经关联到另一个 ERP ID，导入会停止并要求人工核对。父子账户外的 B2B 字段不会随 ERP 更新覆盖。
