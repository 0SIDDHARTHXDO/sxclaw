import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const pathFromHere = relative => fileURLToPath(new URL(relative, import.meta.url))
await cp(pathFromHere('../public/'), pathFromHere('../../dist/site/'), { recursive: true })
