# 升级跟踪表

本地验收范围见 [回归矩阵](regression-test-matrix.md)。A 为运行复现，B 为源码确认，C 为待实测风险，D 为产品建议。VERIFIED 仅指表内指定验收项。未完成整版验收。

|编号|优先级 / 证据|模块与根因|方案及文件|验收和结果|状态与剩余风险|
|---|---|---|---|---|---|
|01|P0 A|旧发货强依赖配额|15000001_shared_shipping 统一预占|隔离库复现旧问题，验证手动与公共共池|VERIFIED，线上未验证|
|02|P0 B|快照可能覆盖平台占用|独立记录各等级色号预占|跨客户、取消、重试、整单验证|VERIFIED，双连接待测|
|03|P0 C|跨系统无回执|未来推给后台开单员|人工开单与平台预占尚未核销|BLOCKED，可能重复占用|
|04|P0 B|下单仅靠前端互斥|15000002_order_requests、orderIntent.ts、useCart.ts、useOrders.ts、CheckoutPage、uzi-erp-customers|请求重放、冲突、结果归属 PGlite 通过|IMPLEMENTED，真实掉线和多标签竞争待测，旧客户端无编号|
|05|P0 B|服务器复核价格未比较已确认行|同 04，报价变更拒绝并展示前后值|PGlite 拒绝，Mock 核价失败、重新确认测试|IMPLEMENTED，实际价格切换待测|
|06|P0 B|附件失败仍离页且整批删除|useOrderAttachments、CheckoutPage，逐文件绑定和重试，使用用户 ID|Vitest 丢失元数据响应不重复上传|IMPLEMENTED，跨刷新补传及孤儿文件治理未完成|
|07|P0 B|仅按主键更新，零行也提示成功|useOrders.transition 条件更新并读取返回行|Mock 财务和发货通过，真实并发未测|IMPLEMENTED，未增加服务端操作版本|
|08|P0 B|财务请求重发可能重复记账，读取失败复用旧流水|15000003_finance_replay、useFinance、FinancePage、OrderDetailPage|PGlite 同号重试、金额冲突、客户校验和 Vitest 跨单失败通过|IMPLEMENTED，浏览器会话外需人工查账|
|09|P0 B|仓库列表只展示行数且直接发货|WarehousePage、OrderDetailPage、shippingReview.ts、Dialog|两浏览器核对等级、色号、箱数后才更新|VERIFIED，按规则只允许整单发货|
|10|P0 B|客服工作台复用会话组件，旧请求可晚到|StaffChatWorkspacePage、ChatWindow、ChatPanel 按会话重建，卸载阻断轮询|已检查 key 和卸载，缺延迟乱序端到端用例|IMPLEMENTED，草稿不跨会话保留|
|11|P0 B|空会话首条和同尾编辑不更新，查询过滤撤回|messageWindow、ChatPanel、chat/messages，替换最新窗口和双字段游标|Vitest 首条、编辑、撤回、历史保留通过|IMPLEMENTED，窗口外撤回和大量离线消息需补齐|
|12|P1 B|通知失败整体回滚，初始查询覆盖新事件|useNotifications，局部回滚、版本与期间事件合并|Vitest 并发切换、去重及失败回滚通过|VERIFIED，重连全量校正待测|
|13|P1 B|列表与详情共用版本，跨页互相失效|useOrders、OrderDetailPage、OrderPayPage，独立状态及参数监听|Vitest 同实例并发及 reset 通过|VERIFIED，跨页实时失效仍有限|
|14|P1 B|订单无限制请求，超时显示空记录|OrderHistoryPage、useOrders，50 行游标、明确慢请求|Vitest 51 行分页通过|IMPLEMENTED，搜索只查已加载项，服务端搜索及独立统计待做|
|15|P1 C|跨客户草稿与同浏览器多标签写入竞争|useCart、useCheckoutAccounts，增加购物车版本、请求绑定买家和收货对象|旧持久化测试通过，跨客户草稿隔离未验收|IN_PROGRESS，仍有共享的 cart:current|
|16|P1 C|同步健康状态未完整呈现|sync-ledger-inventory、ProductBrowsePage|已有空快照和时间校验，缺异常看板|TODO，需来源完整性标志和告警|
|17|P1 D|事件、离线和全局页面状态规范|AppLayout、useOrderStatusCache、页面公共组件|已梳理现有事件，未统一实现|TODO，需跨页面与断网回归|
|18|P1 D|批量采购、客户工作台、多语言和无障碍全面检查|目录、AccountsAdminPage、导航及 locales|保留现有功能，新增键和窄屏抽测|IN_PROGRESS，仍有历史硬编码和未覆盖尺寸|
|19|P2 C|大包及长期 GPU 内存增长风险|productShowroom.ts、ProductShowroom.vue、Vite|构建体积和预览测试见矩阵|TODO，缺长时资源采样和真实移动设备|
|20|P2 D|持续集成缺采购和履约回归|ci.yml 扩充原双浏览器 job|本地测试通过，远端未运行|IMPLEMENTED，需检查远端结果|
|21|P3 D|复购、收藏、采购单复制、PDF、拣货单、客服统计|待核心流程稳定后独立排期|未实施|DEFERRED，不改变现有业务政策|
