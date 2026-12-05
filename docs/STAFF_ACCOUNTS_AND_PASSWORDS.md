# 员工账号与密码

## 创建员工账号

管理员登录后打开 `/admin/staff`，点击“新建员工”，填写邮箱、初始密码、姓名和角色。该流程直接创建内部员工账号，不使用客户邀请。可选角色为管理员、审核员、仓库和财务。

第一个管理员需先按 `supabase/migrations/0009_seed.sql` 中记录的初始化流程建立；之后由管理员在员工账号管理页创建其他内部用户。

创建账号的 `create-staff-user` Edge Function 支持 Vercel 部署，以及通过 HTTP/HTTPS 访问的本机地址 `localhost`、`127.0.0.1`、`[::1]`。本机端口不限，避免 Vite 在默认端口被占用后切换到 `5174` 等端口时出现 `403 forbidden origin`。此来源检查之外，函数仍要求有效的登录 JWT 和管理员角色。

修改来源规则后需单独部署函数（不涉及数据库迁移）：

```sh
supabase functions deploy create-staff-user --project-ref olnawzjgfrbduzfithjj --use-api
```

## 修改或重置员工密码

- 管理员直接设置：在员工行点击钥匙图标，填写并确认新密码，然后点击“设置新密码”。
- 生成临时密码：同一窗口也能生成随机临时密码，并复制后安全地交给员工。
- 员工自行找回：登录页点“忘记密码？”，输入账号邮箱，打开邮件中的链接后设置新密码。

Supabase Dashboard 的 **Authentication → URL Configuration** 应将站点 URL 设置为 B2B 前端实际域名，并把以下地址加入 Redirect URLs：

- `https://<你的生产域名>/reset-password`
- `https://*.vercel.app/reset-password`（使用 Vercel 预览部署时）
- `http://localhost:5173/reset-password`（本地开发时）

邮件模板使用 Supabase 默认确认/重置链接（`{{ .ConfirmationURL }}`）。应用会将邮件恢复会话导向密码设置页，也会处理未指定专用回调路径、跳回站点根目录的恢复邮件。
