-- 仅在流水账源库执行。恢复原库存同步专用账号的库存查看权限，不修改其他账号或写权限。
do $$
declare matched integer;
begin
  update ledger.app_users a
     set perms = array_append(array_remove(a.perms, 'stock:view'), 'stock:view')
    from auth.users u
   where u.id = a.id and a.active and a.name = 'B2B 库存同步'
     and u.email ~ '^stock-sync-[a-z0-9]+@example[.]com$';
  get diagnostics matched = row_count;
  if matched <> 1 then raise exception '请核对流水账同步账号，未匹配唯一有效账号'; end if;
end $$;
