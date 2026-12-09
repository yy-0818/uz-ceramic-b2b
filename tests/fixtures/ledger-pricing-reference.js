// 来自 ledger web/src/330_核价.js checkCat/checkLine 与 350_价格表.js ptAt，2026-12-08。
// 固定参考用于独立比对；测试优先读取本机的当前流水账源码。
function checkCat(cat) {
  const parts = cat.split(/[、;；,，]/).map((x) => x.trim()).filter(Boolean);
  const kind = ['降级', '处理', '特价'].find((k) => parts.slice(1).some((x) => x.includes(k))) || '标准';
  return { product: parts[0] || '', kind };
}
// 核一行：返回 { g: 分组, want: 应该的价（没有就是 null）, why: 说明 }
function checkLine(D, custByName, x) {
  const c = custByName.get(x.cust);
  if (x.spec === '差价' || /差价/.test(x.cat)) return { g: '人工看', want: null, why: '差价单，人工检查', cash: true };
  if (c?.check_mode === '核对附件') return { g: '人工看', want: null, why: '附件，人工核对' };
  if (c?.check_mode === '免核') return { g: '免核', want: null, why: '免核客户' };
  const done = (want, what) => {
    if (x.price === null) return { g: '错误', want, why: '单据上没有单价' };
    const diff = Math.round((x.price - want) * 10000) / 10000;   // 和 Excel 一样要完全相等，只抹掉小数误差
    return diff === 0 ? { g: '正确', want, why: what } : { g: '错误', want, diff, why: `${what}；单价${diff > 0 ? '高' : '低'}了 ${pfmt(Math.abs(diff))}` };
  };
  if (x.grade === '3级') return done(CHECK_GRADE3, `3级统一价 ${CHECK_GRADE3}`);
  if (!c) return { g: '无价格表', want: null, why: '客户名单里没有这个客户' };
  if (c.check_mode === '无价格表') return { g: '无价格表', want: null, why: '客户还没定价格表' };
  if (x.acct && c.account !== x.acct) return { g: '错误', want: null, why: `客户分类不对：这个客户是${c.account}，单据是${x.acct}` };
  if (!x.date) return { g: '人工看', want: null, why: '单据日期认不出来，不知道按哪天的价核' };
  const { product, kind } = checkCat(x.cat);
  if (!D.products.some((p) => p.code === product)) return { g: '人工看', want: null, why: `类别“${x.cat}”价格表里没有这个型号` };
  if (kind === '降级') {
    if (c.account !== '现金美金') return { g: '错误', want: null, why: `降级货只能开现金单，${c.account}不该开` };
    const a = ptAt(D, c.id, '2级', '', x.date), t = a && D.byId.get(a.table_id), v = ptPrice(t, product);
    if (!a) return { g: '人工看', want: null, why: `${x.date} 这个客户没有 2级价格表，降级价定不了` };
    return v === null ? { g: '人工看', want: null, why: `${t.no}（2级）没有 ${product} 的价，降级价定不了` } : done(v, `降级 = ${t.no}（2级）的标准价`);
  }
  if (!['1级', '2级'].includes(x.grade)) return { g: '人工看', want: null, why: `等级“${x.grade}”认不出来` };
  let a = ptAt(D, c.id, x.grade, '', x.date);
  if (!a) {   // 按出口国分表：先看订单号写的是哪一个（Excel 的做法），再看出口国
    const cs = [...new Set((D.byCust.get(c.id) || []).filter((y) => y.grade === x.grade && y.country).map((y) => y.country))];
    if (cs.length) {
      const pick = (t) => (t ? cs.filter((k) => k === t.replace(/^EXPORT\s*/i, '')) : []);
      const hit = pick(x.order).length === 1 ? pick(x.order) : pick(x.country);
      if (hit.length !== 1) return { g: '人工看', want: null, why: `这个客户${x.grade}按出口国分表（${cs.join(' / ')}），单据的订单号“${x.order}”、出口国“${x.country}”都对不上，人工选` };
      a = ptAt(D, c.id, x.grade, hit[0], x.date);
    }
  }
  if (!a) return { g: '人工看', want: null, why: `${x.date} 这个客户没有${x.grade}价格表` };
  const t = D.byId.get(a.table_id), v = ptPrice(t, product, kind), name = `${t.no}（${x.grade}${a.country ? ' ' + a.country : ''}）`;
  if (v === null) return { g: '人工看', want: null, why: `${name} 没有 ${product} 的${ptKindName(kind)}` };
  return { ...done(v, kind === '标准' ? name : `${name} ${ptKindName(kind)}`), t };
}

function ptAt(D, cid, grade, country, date) {
  let best = null;
  for (const a of D.byCust.get(cid) || []) if (a.grade === grade && a.country === country && a.valid_from <= date && (!best || a.valid_from > best.valid_from)) best = a;
  return best;
}
