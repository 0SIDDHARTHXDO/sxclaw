import { expect, it } from 'vitest'
import { androidViewTreeSchema } from '@openassist/shared-contracts'
import { parseViewTree } from './android-view-tree'

const start = '<hierarchy rotation="0">'
const end = '</hierarchy>'
const node = '<node package="a.b" class="View" enabled="true" password="false" bounds="[10,10][100,100]"'
const parse = (raw:string) => parseViewTree(raw, 'a.b', 1080, 2400, 'Physical density: 420\nOverride density: 320')
it('preserves parent relationships, labels and effective density', () => {
  const tree = parse(start+node+' clickable="true">'+node+' text="Hello &amp; &#x41;" />'+node+' clickable="true"/></node>'+end+'UI hierchary dumped to: /dev/tty')
  expect(androidViewTreeSchema.parse(tree)).toEqual(tree)
  expect(tree.density).toBe(320)
  expect(tree.nodes[0]).toMatchObject({parent:-1,depth:0,unlabelled:false})
  expect(tree.nodes[1]).toMatchObject({parent:0,depth:1,label:'Hello & A'})
  expect(tree.nodes[2]?.unlabelled).toBe(true)
})
it('omits editable fields and passwords from the view list', () => {
  for (const n of [node.replace('false','true'),node.replace('View','android.widget.EditText')]) {
    expect(JSON.stringify(parse(start+n+' text="hidden" content-desc="hidden"/>'+end))).not.toContain('hidden')
  }
})
it('refuses invalid bounds, ambiguous attributes, stale packages and incomplete or excessive trees', () => {
  for (const content of [node+'/>bad',node+' package="a.b"/>',node.replace('a.b','a.c')+'/>',
    node.replace('100,100','2000,2000')+'/>',node+'>','<!DOCTYPE hierarchy>',(node+'>').repeat(66)+'</node>'.repeat(66),
    node+'>'+(node+'/>').repeat(1000)+'</node>']) expect(()=>parse(start+content+end)).toThrow()
  expect(()=>parse(start+node+'/>')).toThrow()
})
