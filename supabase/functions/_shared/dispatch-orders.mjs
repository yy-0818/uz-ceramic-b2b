export async function dispatchOrders(local, ledger, start = Date.now()) {
  let sent = 0,
    failed = 0
  for (let i = 0; i < 20 && Date.now() - start < 35000; i++) {
    const { data: job, error } = await local.rpc('claim_ledger_order')
    if (error) throw Error(error.code)
    if (!job) break
    if (job.skipped) {
      failed++
      continue
    }
    let failure = null
    try {
      const r = await ledger.rpc('b2b_receive', { p_payload: job.payload })
      if (r.error || r.data !== job.payload.id) failure = r.error?.code || 'INVALID_ACK'
    } catch {
      failure = 'NETWORK'
    }
    const ack = await local.rpc('finish_ledger_order', {
      p_id: job.payload.id,
      p_ticket: job.ticket,
      p_error: failure,
    })
    if (ack.error) throw Error(ack.error.code)
    if (failure) failed++
    else sent++
  }
  return Response.json({ sent, failed }, { status: failed ? 502 : 200 })
}
