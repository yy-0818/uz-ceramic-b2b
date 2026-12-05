# UziERP 客户覆盖同步

账号管理 → 上传档案库 → 从 UziERP 同步，先获取完整客户库并预览，再点击“确认覆盖同步”。同步重新读取 UziERP 并校验预览指纹；来源变化时要求重新预览，避免覆盖未核对的数据。

- UziERP 客户 ID 是稳定标识，名称和类别重置后仍更新原客户账号。
- 覆盖客户名称、公司名称、税号、账户类型、状态及所属类别。
- 整个旧类别能明确对应一个新类别时沿用父账号 ID；拆分类别或合并类别时按最新类别归类。
- UziERP 当前不存在的父子账号停用并标记归档，管理页默认隐藏。勾选“显示 UziERP 同步停用的旧账号”可查看。
- 不删除历史账号及订单关联，保留已有账号的登录关联、余额和库存权限；内部员工哨兵账号不参与覆盖。
- 空客户库、无效数据、重复 ID 或同类同名客户会拒绝同步。全部写入在一个 PostgreSQL 事务中执行，失败时回滚。
- Excel 备用导入仍使用原有合并流程。

## 发布

来源表为 UziERP 的 `public.contract_customers`。B2B 项目的 Edge Function Secrets 需要设置 `UZI_ERP_SUPABASE_URL` 和 `UZI_ERP_SUPABASE_SERVICE_ROLE_KEY`；密钥只存于服务端。首次安装需先执行 `20261205000000_uzi_erp_customer_sync.sql`，建立稳定客户 ID 字段。

先应用 `20261205000001_replace_uzi_erp_customers.sql`，然后部署 `uzi-erp-customers` Edge Function，最后发布前端。函数使用已有的 UziERP 服务端连接配置，浏览器不接触服务角色密钥。替换事务仅允许服务角色调用，Edge Function 验证 B2B 管理员后才执行。

```sh
supabase db push --dry-run
supabase db push
supabase functions deploy uzi-erp-customers --project-ref olnawzjgfrbduzfithjj --use-api
```

发布只安装同步能力；客户资料覆盖在管理员核对预览并点击确认后执行。
