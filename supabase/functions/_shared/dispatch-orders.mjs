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

// Prices are retrieved separately after the matching stock snapshot has taken over.
export async function reconcileOrderPrices(local, ledger) {
  const { data: args, error } = await local.rpc('claim_order_price_receipt')
  if (error) throw Error(error.code)
  if (!args) return
  const receipt = await ledger.rpc('b2b_price_receipt', args)
  if (receipt.error) throw Error(receipt.error.code)
  if (receipt.data?.id !== args.p_id || receipt.data?.number !== args.p_no) throw Error('RECEIPT_MISMATCH')
  const result = await local.rpc('apply_order_price_receipt', { p_receipt: receipt.data })
  if (result.error) throw Error(result.error.code)
}

export async function trackOrders(local, ledger) {
  const { data, error } = await local.rpc('claim_order_tracking')
  if (error) throw Error(error.code)
  const jobs = [...data]
  const failures = []
  async function worker() {
    while (jobs.length) {
      const j = jobs.shift()
      try {
        const result = await ledger.rpc('b2b_exchange', { p_id: j.order_id, p_change: j.change_request })
        if (result.error) throw Error(result.error.code)
        const ack = await local.rpc('apply_order_tracking', {
          p_id: j.order_id,
          p_lease: j.lease,
          p_result: result.data,
        })
        if (ack.error) throw Error(ack.error.code)
        // Files arrive after checkout. Renew separately so retries never change the order payload.
        // The Ledger migration installs the file RPC and the nullable invoice key together.
        if (Array.isArray(j.files) && Object.hasOwn(result.data, 'invoice') && !result.data.cancelled_by) {
          let links = []
          if (j.files.length) {
            const signed = await local.storage.from('order-attachments').createSignedUrls(j.files, 900)
            if (signed.error || signed.data?.length !== j.files.length || signed.data.some((x) => !x.signedUrl))
              throw Error('ATTACHMENT_SIGN')
            links = signed.data.map((x) => x.signedUrl)
          }
          const files = await ledger.rpc('b2b_refresh_files', { p_id: j.order_id, p_links: links })
          if (files.error) throw Error('ATTACHMENT_RETRY')
        }
      } catch (err) {
        failures.push(err)
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker))
  if (failures.length) throw failures[0]
}
