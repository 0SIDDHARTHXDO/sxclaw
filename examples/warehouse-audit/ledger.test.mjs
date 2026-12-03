import assert from 'node:assert/strict'
import test from 'node:test'
import { Ledger } from './ledger.mjs'

const incoming = { id: 'receive', sku: 'A', from: '', to: 'East', units: 8 }
const outbound = { id: 'move', sku: 'A', from: 'East', to: 'West', units: 3 }
test('receipts, transfers and shipments reconcile by site', () => {
  const ledger = new Ledger()
  for (const event of [incoming, outbound, { ...outbound, id: 'ship', from: 'West', to: '', units: 2 }]) ledger.apply(event)
  assert.deepEqual(ledger.summary(), { events: 3, units: 6, sites: [
    { site: 'East', products: 1, units: 5 }, { site: 'West', products: 1, units: 1 }
  ] })
})
test('identical retries are idempotent and conflicting IDs leave balances intact', () => {
  const ledger = new Ledger()
  ledger.apply(incoming)
  assert.equal(ledger.apply({ ...incoming }), false)
  assert.throws(() => ledger.apply({ ...incoming, units: 2 }), /Conflicting/)
  assert.equal(ledger.summary().units, 8)
})
test('a rejected transfer can be retried after replenishment', () => {
  const ledger = new Ledger()
  assert.throws(() => ledger.apply(outbound), /Insufficient/)
  assert.deepEqual(ledger.summary(), { events: 0, units: 0, sites: [] })
  ledger.apply(incoming)
  assert.equal(ledger.apply(outbound), true)
})
test('rejects invalid quantities, self-transfers and balance overflow', () => {
  const ledger = new Ledger()
  for (const units of [0, -1, 1.5, Infinity]) assert.throws(() => ledger.apply({ ...incoming, units }))
  assert.throws(() => ledger.apply({ ...outbound, to: 'East' }))
  ledger.apply({ ...incoming, units: Number.MAX_SAFE_INTEGER })
  assert.throws(() => ledger.apply({ ...incoming, id: 'extra' }), /overflow/)
  assert.equal(ledger.summary().events, 1)
})
