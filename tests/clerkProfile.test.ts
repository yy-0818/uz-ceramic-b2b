// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it, expect } from 'vitest'
import { clerk, allows } from '../src/lib/staffPermissions'

it('enforces clerk limits and explicit staff editing independently', async () => {
  const db = new PGlite()
  const id = '00000000-0000-0000-0000-000000000001'
  const target = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create schema staff_access;
 create function auth.uid() returns uuid language sql as $$select '${id}'::uuid$$;
 create function public.is_super_admin() returns boolean language sql as $$select current_setting('test.super')='yes'$$;
 set test.super='yes';
 create table users(id uuid primary key,role text,full_name text,phone text,is_super_admin boolean default false,staff_disabled boolean default false,staff_permissions text[],created_at timestamptz,account_id uuid,is_main boolean);
 create function staff_access.signal_change() returns trigger language plpgsql as $$begin return new; end$$;
 insert into users(id,role) values('${id}','admin'),('${target}','guest');`)
    await db.exec(await readFile('supabase/migrations/20261224120150_clerk_profile.sql', 'utf8'))
    await db.exec(`create trigger protect_staff_permissions before insert or update on users for each row execute function staff_access.protect();
 create table auth.users(id uuid primary key, email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
 create trigger provision after insert on auth.users for each row execute function public.fn_handle_new_user();
 insert into auth.users values('00000000-0000-0000-0000-000000000003','test@example.com','{"staff_role":"clerk"}','{}');
 select set_staff_role('${target}','clerk')`)
    expect(
      (
        await db.query(
          "select role,is_clerk,staff_permissions from users where id='00000000-0000-0000-0000-000000000003'",
        )
      ).rows[0],
    ).toMatchObject({ role: 'admin', is_clerk: true, staff_permissions: clerk })
    const get = async () =>
      (await db.query(`select is_clerk,staff_permissions,full_name from users where id='${target}'`)).rows[0]
    expect(await get()).toMatchObject({ is_clerk: true, staff_permissions: clerk })
    expect(allows({ role: 'admin', is_clerk: true, staff_permissions: null }, 'accounts')).toBe(false)
    await expect(db.exec(`update users set staff_permissions='{finance}' where id='${target}'`)).rejects.toThrow()
    await db.exec("set test.super='no'")
    const edit = () => db.exec(`select edit_staff_profile('${target}',' Test ',null)`)
    await expect(edit()).rejects.toThrow()
    await expect(db.exec(`update users set edit_staff=true where id='${id}'`)).rejects.toThrow()
    await db.exec(`set test.super='yes';update users set edit_staff=true where id='${id}';set test.super='no'`)
    await db.query('select managed_accounts(false)')
    await expect(db.query('select managed_accounts(true)')).rejects.toThrow()
    await edit()
    expect(await get()).toMatchObject({ full_name: 'Test', staff_permissions: clerk })
    await expect(db.exec(`select set_staff_role('${target}','admin')`)).rejects.toThrow()
    await db.exec(`set test.super='yes';select set_staff_role('${target}','admin')`)
    expect(await get()).toMatchObject({ is_clerk: false, staff_permissions: null })
  } finally {
    await db.close()
  }
}, 15000)
