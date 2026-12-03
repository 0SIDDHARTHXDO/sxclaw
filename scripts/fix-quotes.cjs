// Repair the stray ''' tokens left in remove-meetings-css.cjs (from template writing).
const fs = require('fs')
const p = 'scripts/remove-meetings-css.cjs'
let s = fs.readFileSync(p, 'utf8')
s = s.split("'''").join('`')
fs.writeFileSync(p, s)
console.log('quotes repaired')
