# TilePort 历史单据和客户对账

在流水账项目的 SQL 编辑器用数据库管理员身份操作。每个文件整段单独执行，按编号顺序进行。遇到报错请停止，保留错误信息。不要把脚本放到 TilePort 数据库运行。

1. 01_preflight.sql 只读。核对 sync_accounts 为 1，核对订单、销售、收款、对账单的数量和日期。编辑器若只显示最后一组，请分别运行其中的 SELECT。未归属记录须由财务核对，同名账户暂停对账查询。确认同步账号专用于服务端且权限符合预期，再安装。
2. 02_install.sql 在事务内创建或替换 ledger.b2b_history_v1 并给现有专用同步用户追加 b2b:history。不会重放订单或更改库存、收付款和对账记录。该接口有权按客户 ID 跨客户查询，最终用户范围由 TilePort 服务端校验。同步账号凭据不得分发到前端。请另行检查现有 sales_lines 直接读取权限，本脚本不调整已有策略。
3. 03_verify.sql 只读。模拟专用用户，选择一个有销售记录的在用客户，优先有对账单的客户。应返回 10 行。orders 的 hidden_ok 应为 true，若 first_page 为 0 则不能证明有价数据已脱敏。ledger 的 has_balance 和 balance_matches 应为 true。空白表示未验证或该项不适用，false 需排查。各模式首屏最多 25 条，部分模式无记录属正常情况。验证结束自动回滚会话设置。

请回传预检统计、安装成功与否及验收结果。不要提供密钥、登录信息或客户明细。若需紧急停用新接口，可由管理员执行下列语句。重新执行 02 可恢复。

```sql
revoke execute on function ledger.b2b_history_v1(bigint[],text,date,date,text,integer,boolean) from authenticated;
```
