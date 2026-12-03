import { readFileSync } from 'node:fs'
import { join, normalize } from 'node:path'
const root = 'D:/NEWAP/release/manual-engineering-rc23'
const { extractFile } = await import('file:///D:/NEWAP/node_modules/@electron/asar/lib/asar.js')
const archive = join(root, 'win-unpacked/resources/app.asar')
const app = JSON.parse(extractFile(archive, normalize('package.json')).toString())
console.log('packaged', app.name, app.version)
const main = extractFile(archive, normalize('out/main/index.js')).toString()
console.log('jvm-debug-asset-in-asar:', main.includes('SxclawJvmDebug') || main.includes('jvm-debug/SxclawJvmDebug.java'))
const envText = readFileSync('D:/NEWAP/.env', 'utf8')
const supabaseHost = new URL(envText.match(/MAIN_VITE_SUPABASE_URL=(.*)/)?.[1]?.replace(/^"|"$/g, '') ?? '').host
const siteHost = new URL(envText.match(/MAIN_VITE_AUTH_SITE_URL=(.*)/)?.[1]?.replace(/^"|"$/g, '') ?? '').host
console.log('hosted-auth-host-present:', main.includes(supabaseHost), 'auth-site-present:', main.includes(siteHost))
console.log('service-role-shaped-reference:', /\bservice_role\b|\bSUPABASE_SERVICE_KEY\b/u.test(main))
