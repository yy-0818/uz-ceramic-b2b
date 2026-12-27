/** Deterministic UI data. Intercepts the Vite client module; never contacts Supabase. */
export const uiSupabaseModule = `
export const sessionFetch = (...args) => fetch(...args)
export const bootstrapError = null
export const isSupabaseConfigured = true
const now = '2026-12-01T10:00:00Z'
const parent = { id: 'parent-1', parent_id: null, account_name: 'Tashkent Ceramics', company_name: 'Tashkent Ceramics', account_type: '1_public', status: 'active', login_email: 'orders@example.com', inn: '123456789', is_main: false, created_at: now, updated_at: now }
const sub = { ...parent, id: 'sub-1', parent_id: parent.id, account_name: 'Tashkent · Main showroom', is_main: true }
const admin = { id: 'admin-1', account_id: parent.id, full_name: 'Admin User', role: 'admin', is_super_admin: !window.__ordinaryAdmin, staff_disabled: false, phone: '+998 90 123 45 67', created_at: now, updated_at: now }
const guest = { ...admin, is_clerk: false, id: 'checker-1', full_name: 'Dilshod Karimov', role: 'guest', is_super_admin: false }
const signedInUser = window.__testCustomer
  ? { ...guest, role: 'test_customer' }
  : window.__catalogGuest ? guest : admin
const testCustomer = { id: 'test-customer-1', account_id: parent.id, full_name: 'Trial customer', role: 'test_customer', is_super_admin: false, staff_disabled: false, phone: null, created_at: now }
const records = { users: [admin, guest, testCustomer], accounts: [parent, sub] }
if(sessionStorage.getItem('mock-layout')) records.workspace_layouts=[JSON.parse(sessionStorage.getItem('mock-layout'))]
if (window.__testCustomer) records.users[1] = signedInUser
if (window.__catalogGuest) records.v_products_with_colors = [
  { product_id: 'product-1', model: 'GUEST-001', ...(window.__catalogGuest ? {total_boxes_level1:10,total_boxes_level2:0,colors:[{color_code:'D1',stock_level:1,boxes:10}]} : {}), category: '12F', image_url: null },
]
function from(table) {
  let filters = [];let ids=null
  let ledgerStatuses = null, historyStatuses = null
  let operation = 'select'
  let patch = null
  const result = async (single = false) => {
    if (operation !== 'select') {
      await new Promise(resolve => setTimeout(resolve, 250))
      if (window.__uiFailUpdate) return { data: null, error: { message: '模拟保存失败，请重试' } }
    }
    let rows = (records[table] || []).filter(row => filters.every(([key, value]) => row[key] === value))
    if(ids)rows=rows.filter(r=>ids.includes(r.id))
    if (historyStatuses) rows = rows.filter(row => {
      const p = row.ledger_progress
      if (!p) return historyStatuses.includes(row.status)
      const status = p.status === 'cancelled' ? 'cancelled' : p.invoice === 'signed' ? 'accounted'
        : p.shipped_at || p.status === 'shipped' ? 'shipped' : p.doc ? 'issued' : 'pending'
      return historyStatuses.includes(status)
    })
    if (ledgerStatuses) rows = rows.filter(row => ledgerStatuses.includes(row.ledger_progress?.status ?? row.status))
    if (patch) rows.forEach(row => Object.assign(row, patch))
    return { data: single ? rows[0] ?? null : rows, error: null, count: rows.length }
  }
  const chain = {
    abortSignal: () => chain,
    select: () => chain,
    eq: (key, value) => { filters.push([key, value]); return chain },
    or: (expression) => {
      const native = 'and(ledger_progress.is.null,status.in.('
      if (expression.startsWith(native)) historyStatuses = expression.slice(native.length).split(')')[0].split(',')
      else if (expression.includes('ledger_progress->>doc.not.is.null')) historyStatuses = ['issued']
      const prefix = 'ledger_progress->>status.in.('
      if (expression.startsWith(prefix)) ledgerStatuses = expression.slice(prefix.length).split(')')[0].split(',')
      return chain
    },
    in: (k,v) => {if(table==='users'&&k==='id')ids=v;return chain}, is: () => chain, not: () => chain, neq: () => chain,
    order: () => chain, limit: () => chain, range: () => chain, gt: () => chain,
    update: (value) => { operation = 'update'; patch = value; return chain },
    insert: () => { operation = 'insert'; return chain },
    upsert: () => { operation = 'upsert'; return chain },
    delete: () => { operation = 'delete'; return chain },
    single: () => result(true), maybeSingle: () => result(true),
    then: (resolve, reject) => result().then(resolve, reject),
  }
  return chain
}
const channel = (topic) => {
  const chain = { on: (_kind, _filter, callback) => {
    if (_filter?.table==='staff_access_revision' && _filter.filter==='user_id=eq.'+signedInUser.id) {
      window.__accessChange=(changes,signal=true)=>{
        const i=records.users.findIndex(u=>u.id===signedInUser.id)
        records.users[i]={...records.users[i],...changes}
        if(signal)callback({})
      }
    }
    if (topic === 'account-directory-revision') window.__updateDirectory = callback
    return chain
  }, subscribe: () => chain, unsubscribe: async () => {}, track: async () => {}, untrack: async () => {}, send: async () => {}, presenceState: () => ({}) }
  return chain
}
export const supabase = {
  from, channel, removeChannel: async () => {},
  functions: { invoke: async (name, { body }) => {
    if(window.__catalogGuest && body.action==='inventory')return {data:{rows:[{model:'GUEST-STOCK',group:'West',physical:75,available:50,first:50,held:25}]},error:null}
    window.__directoryCalls = (window.__directoryCalls || 0) + 1
    window.__directoryActions = [...(window.__directoryActions || []), body.action]
    if (window.__directoryGate) await window.__directoryGate
    if (window.__directoryFailure) return { data: null, error: { message: '外部客户服务暂不可用' } }
    const accounts = records.accounts
      .filter(account => body.includeArchived || !account.uzi_erp_archived)
      .map(account => ({ ...account, account_name: window.__customerRename && !account.parent_id ? window.__customerRename : account.account_name, source: account.uzi_erp_archived ? 'unavailable' : 'uzi_erp' }))
    const pricing = body.includePricing ? {
      customers: [{ account_id: sub.id, check_mode: '核价', assignments: [
        { id: 1, grade: '1级', country: '', table_id: 1, valid_from: '2026-01-01' },
      ] }],
      tables: [{ id: 1, no: 'N01' }],
      codes: ['12P', '12B', '12S', '12G', '12Y'].map(code => ({ code, grp: '12亮面' }))
        .concat(['12J', '12JH', '12R'].map(code => ({ code, grp: '12哑光' }))),
      prices: [{ table_id: 1, product: '12J', kind: '标准', value: 6.25 }],
    } : undefined
    const exchangeRate = body.includePricing ? { uzsPerUsd: 12000, effectiveDate: '2026-01-01', fetchedAt: now } : undefined
    const exchangeRates = body.includePricing ? [['USD', 12000, 17.49], ['RUB', 145.69, -0.14], ['CNY', 1815.72, 0], ['EUR', 13153.62, null]]
      .map(([currency, uzsPerUnit, change]) => ({ currency, uzsPerUnit, change, effectiveDate: '2026-01-01' })) : []
    return { data: { accounts, pricing, exchangeRate, exchangeRates, retrieved_at: new Date().toISOString() }, error: null }
  } },
  rpc: async (name, args) => {
    if (name === 'platform_order_page') return {data:null,error:{code:'PGRST202',message:'Missing platform_order_page'}}
    if(name==='save_workspace'){
      const old=records.workspace_layouts?.[0]||{layout_version:0}
      if(old.layout_version!==args.p_version||window.__layoutConflict)return {data:0,error:null}
      const row={...old,user_id:admin.id,pins:args.p_pins,layout_version:old.layout_version+1,[args.p_mobile?'mobile_layout':'desktop_layout']:args.p_layout}
      records.workspace_layouts=[row]
      sessionStorage.setItem('mock-layout',JSON.stringify(row))
      return {data:row.layout_version,error:null}
    }
    if(name==='workspace_exceptions')return {data:{count:0,mine:0,open:0,total:0,staff:[],rows:[],manager:true},error:null}
    if(name==='workspace_queue'){
      if(window.__queueFailed)return {error:{message:'offline'}}
      const staff=admin.role==='admin'
      const counts={}
      const rows=(records.orders||[]).map((o,i)=>{
        if(['shipped','cancelled'].includes(o.status))return
        const kind=o.parent_review==='pending'?(staff?null:admin.account_id===sub.id?'waiting':'review'):o.status==='accounted'||o.ledger_progress?.doc?(staff?admin.is_clerk?null:'ship':'dispatch'):staff?'follow':'processing'
        if(!kind)return
        counts[kind]=(counts[kind]||0)+1
        return {...o,kind,customer:staff?o.account.account_name:o.sub_account?.account_name,age_hours:o.age??i}
      }).filter(r=>r&&(!args.p_kind||args.p_kind===r.kind||(args.p_kind==='progress'&&r.kind!=='review'))&&(!args.p_party||args.p_party===r.customer)&&r.age_hours>=args.p_hours&&(r.order_no+' '+r.customer).includes(args.p_query))
      rows.sort((a,b)=>args.p_newest?a.age_hours-b.age_hours:b.age_hours-a.age_hours)
      return {data:{parties:[...new Set((records.orders||[]).map(o=>staff?o.account?.account_name:o.sub_account?.account_name).filter(Boolean))],counts,total:rows.length,at:'2026-12-24T10:32:00+05:00',rows:rows.slice(args.p_page*args.p_limit,(args.p_page+1)*args.p_limit)},error:null}
    }
    if (name === 'catalog_compact') return { data: null, error: {code:'PGRST202'} }
    if (name === 'managed_accounts') return { data: {
      members: records.users.filter(u => !u.staff_disabled && (u.role==='test_customer')===args.p_tests)
        .map(u=>({...u,email:u.id+'@example.com'})), categories:['Retail','Export',...Array.from({length:22},(_,i)=> 'Group '+i)]
    },error:null }
    if (name === 'test_stock_catalog') return {data:{demo:true},error:null}
    if (name === 'set_test_scopes') testCustomer.scopes=args.p_categories
    if (name === 'remove_managed_account') records.users.find(u=>u.id===args.p_user_id).staff_disabled=true
    if (name === 'set_staff_role') {
      const member = records.users.find(user => user.id === args.p_user_id)
      if (member) member.role = args.p_role
      window.__changedStaffRole = args
    }
    return { data: [], error: null }
  },
  auth: {
    getSession: async () => ({ data: { session: { user: signedInUser, access_token: 'ui-test-token' } }, error: null }),
    getUser: async () => ({ data: { user: signedInUser }, error: null }),
    onAuthStateChange: (callback) => {
      const revoke = () => callback('SIGNED_OUT', null)
      window.addEventListener('mock-revoke-session', revoke)
      return { data: { subscription: { unsubscribe() { window.removeEventListener('mock-revoke-session', revoke) } } } }
    },
    signOut: async () => ({ error: null }),
  },
}
`
