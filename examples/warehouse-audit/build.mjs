import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { Ledger } from './ledger.mjs'

const folder = new URL('./data/', import.meta.url)
await mkdir(folder, { recursive: true })
const ledger = new Ledger()
const siteName = n => 'Depot-' + String(n + 1).padStart(3, '0')
let inputRows = 0
for (let site = 0; site < 256; site++) {
  const siteId = siteName(site)
  const movements = []
  for (let product = 0; product < 128; product++) {
    const sku = 'SKU-' + String(product + 1).padStart(3, '0')
    const id = siteId + '-' + sku
    const transfer = { id: id + '-move', sku, from: siteId, to: siteName((site + 1) % 256), units: 3 }
    movements.push(
      { id: id + '-in', sku, from: '', to: siteId, units: 20 + product % 7 },
      transfer, { ...transfer },
      { id: id + '-out', sku, from: siteId, to: '', units: 2 + site % 3 }
    )
  }
  const url = new URL(siteId + '.jsonl', folder)
  await writeFile(url, movements.map(row => JSON.stringify(row)).join('\n') + '\n')
  const records = (await readFile(url, 'utf8')).trimEnd().split('\n')
  for (const row of records) ledger.apply(JSON.parse(row))
  inputRows += records.length
}
const result = { inputRows, ...ledger.summary() }
const output = new URL('./summary.json', import.meta.url)
const temporary = new URL('./summary-' + process.pid + '.tmp', import.meta.url)
await writeFile(temporary, JSON.stringify(result, null, 2) + '\n')
await rename(temporary, output)
console.log(result.events + ' unique movements across ' + result.sites.length + ' depots; ' + result.units + ' units on hand.')
