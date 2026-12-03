import fs from 'node:fs'
const base='docs/implementation/session-ah-titan-evidence/'
const final=JSON.parse(fs.readFileSync(base+'final-gates.json'))
if(final.version!=='0.1.0-rc.ah.2'||final.commands.length!==10||final.commands.some(c=>c.exit!==0))throw new Error('RC2 final receipts not ready')
const summary=`## Current RC2 verification — supersedes interim RC1 references below\n\nCandidate **0.1.0-rc.ah.2**, actual directory \`release/session-ah-rc2/win-unpacked\`. Unit **${final.unit.passed} passed / ${final.unit.failed} failed / ${final.unit.skipped} skipped**; full source **${final.sourceElectron.expected} passed / ${final.sourceElectron.unexpected} failed / ${final.sourceElectron.skipped} skipped / ${final.sourceElectron.flaky} flaky**; actual packaged **${final.packaged.expected} passed / ${final.packaged.unexpected} failed / ${final.packaged.skipped} skipped / ${final.packaged.flaky} flaky**. Both visual comparisons23/23 with zero approvals. Source **${final.source.count} inputs**, \`${final.source.identity}\`, unchanged. Receipts: \`session-ah-titan-evidence/rc2-final/commands.json\`, \`source.json\`, \`package.json\`; consolidated \`final-gates.json\`.\n\nRC2 adds the real scheduler modal/history styling and explicit accessible model label discovered by the late UI test. The permanent source/package UI regression passes. RC1 remains retained historical evidence and is not the final UI candidate. **Overall mission PARTIALLY COMPLETE; full-product/public release NO-GO.** Physical voice, account partition, browser/desktop boundary depth and other limitations remain open.\n\n`
const names=fs.readdirSync('docs/implementation').filter(n=>/^SESSION_AH_.*\.md$/.test(n)&&!['SESSION_AH_DIRECTIVE.md','SESSION_AH_CHANGED_FILES.md','SESSION_AH_FULL_FEATURE_INVENTORY.md'].includes(n))
for(const name of names){const p='docs/implementation/'+name;const s=fs.readFileSync(p,'utf8');const end=s.indexOf('\n');fs.writeFileSync(p,s.slice(0,end+1)+'\n'+summary+s.slice(end+1).trimStart())}
for(const name of ['SXCLAW_USER_GUIDE.md','SXCLAW_RELEASE_NOTES.md','SXCLAW_KNOWN_LIMITATIONS.md']){
 const p='docs/implementation/'+name;let s=fs.readFileSync(p,'utf8').replaceAll('0.1.0-rc.ah.1','0.1.0-rc.ah.2').replaceAll('session-ah-rc1','session-ah-rc2');
 s=s.replace('185 passed',''+final.sourceElectron.expected+' passed').replace('full185/9skip','full'+final.sourceElectron.expected+'/9skip').replace('104/104',`${final.packaged.expected}/${final.packaged.expected}`);
 fs.writeFileSync(p,s)
}
const result={updatedAt:new Date().toISOString(),files:names,summary,policy:'Interim historic sections retained with explicit supersession banner; canonical final receipts govern current counts.'}
fs.writeFileSync(base+'rc2-report-reconciliation.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({updated:names.length,source:final.sourceElectron.expected,package:final.packaged.expected}))
