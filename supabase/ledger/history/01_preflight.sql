-- 流水账管理员：只读统计，不返回姓名、金额、凭证或证件。
begin transaction read only;
select count(*) as sync_accounts from ledger.app_users
 where name='B2B 库存同步' and active and not full_admin and 'b2b:bal'=any(perms) and 'b2b:stock'=any(perms);
select count(*) as ambiguous_names from (
  select lower(trim(name)) from ledger.customers where deleted_at is null group by 1 having count(*)>1
) x;
select count(*) as orders, min(doc_date),max(doc_date),
 count(*) filter(where void_at is not null) as voided,
 count(*) filter(where converted_at is not null and not exists
 (select from ledger.sales_lines s where s.customer_id=o.customer_id and s.deleted_at is null and s.doc_no=o.sales_doc_no)) as converted_without_sale
 from ledger.sales_orders o;
select count(*) as active_lines, count(distinct (customer_id,doc_date,doc_no)) as account_documents,
 min(doc_date),max(doc_date),count(*) filter(where customer_id is null) as unassigned,
 count(*) filter(where is_return) as return_lines,count(*) filter(where spec='差价') as price_adjustments
 from ledger.sales_lines where deleted_at is null;
select count(*) as receipts,min(date),max(date),count(*) filter(where customer_id is null) as unassigned
 from ledger.v_receipts_bal where deleted_at is null and deposit_id is null;
select count(*) as statements,min(end_date),max(end_date),count(*) filter(where customer_id is null) as unassigned
 from ledger.customer_statements where deleted_at is null;
select count(*) as linked_docs from ledger.customer_statement_docs where deleted_at is null;
select count(*) as accounts_with_balance from ledger.rpt_customers((now() at time zone 'Asia/Tashkent')::date) where customer_id is not null;
rollback;
