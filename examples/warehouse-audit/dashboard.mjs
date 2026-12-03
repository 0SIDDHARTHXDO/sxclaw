const filter = document.querySelector('#filter')
const body = document.querySelector('tbody')
const totals = document.querySelector('#totals')
const number = new Intl.NumberFormat('en-US')
try {
  const response = await fetch('./summary.json', { cache: 'no-store' })
  if (!response.ok) throw new Error('Missing inventory')
  const result = await response.json()
  totals.textContent = result.sites.length + ' depots · ' + number.format(result.units) + ' units on hand'
  function render() {
    const needle = filter.value.trim().toLowerCase()
    const matches = result.sites.filter(row => row.site.toLowerCase().includes(needle))
    body.replaceChildren(...matches.map(row => {
      const tr = document.createElement('tr')
      for (const value of [row.site, row.products, number.format(row.units)]) {
        tr.insertCell().textContent = String(value)
      }
      return tr
    }))
    document.querySelector('#empty').hidden = matches.length > 0
  }
  render()
  filter.disabled = false
  filter.addEventListener('input', render)
} catch {
  totals.textContent = 'Inventory is unavailable. Run the build task and refresh this page.'
}
