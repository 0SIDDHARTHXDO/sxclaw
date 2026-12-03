export class Ledger {
  #events = new Map()
  #stock = new Map()

  apply(event) {
    const { id, sku, from, to, units } = event
    if (!id || !sku || !Number.isSafeInteger(units) || units <= 0 ||
        from === to || typeof from !== 'string' || typeof to !== 'string') {
      throw new Error('Invalid movement')
    }
    const signature = JSON.stringify([sku, from, to, units])
    if (this.#events.has(id)) {
      if (this.#events.get(id) !== signature) throw new Error('Conflicting event ID')
      return false
    }
    const balance = site => this.#stock.get(site)?.get(sku) ?? 0
    if (from && balance(from) < units) throw new Error('Insufficient stock')
    if (to && !Number.isSafeInteger(balance(to) + units)) throw new Error('Stock overflow')
    const set = (site, value) => {
      if (!this.#stock.has(site)) this.#stock.set(site, new Map())
      this.#stock.get(site).set(sku, value)
    }
    if (from) set(from, balance(from) - units)
    if (to) set(to, balance(to) + units)
    this.#events.set(id, signature)
    return true
  }

  summary() {
    const sites = [...this.#stock].sort(([a], [b]) => a.localeCompare(b)).map(([site, skus]) => ({
      site, products: skus.size, units: [...skus.values()].reduce((n, value) => n + value, 0)
    }))
    return { events: this.#events.size, units: sites.reduce((n, row) => n + row.units, 0), sites }
  }
}
