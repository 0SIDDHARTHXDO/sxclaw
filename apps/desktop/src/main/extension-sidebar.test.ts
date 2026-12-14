import {expect, it} from 'vitest'
import {sidebarViews, viewActions} from './extension-sidebar'

it('uses the publisher activity bar title when the webview has an empty label', () => {
  expect(sidebarViews({
    viewsContainers: {activitybar:[{id:'publisher-ActivityBar', title:'Review'}]},
    views:{'publisher-ActivityBar':[{id:'publisher.SidebarProvider', name:'', type:'webview'}]}
  },'Package')).toEqual([{id:'publisher.SidebarProvider',title:'Review'}])
})

it('keeps multiple webviews in order, omits duplicates, tree views, built-ins and focus command collisions', () => {
  const view = (id:string) => ({id, name:id, type:'webview'})
  expect(sidebarViews({
    viewsContainers:{secondarySidebar:[{id:'tools',title:'%localised%'}]},
    views:{explorer:[view('ignored')],tools:[
      {id:'tree'}, view('A'),view('A'),view('B'),view('not a command'),view('command')
    ]},
    commands:[{command:'command.focus'}]
  },'Tools')).toEqual([{id:'A',title:'Tools · A'},{id:'B',title:'Tools · B'}])
})

it('ignores malformed metadata and never invents a panel for an extension name', () => {
  for (const item of [null,{},[],{viewsContainers:{activitybar:[null,{}, {id:'unknown'}]},views:{unknown:123}}]) {
    expect(sidebarViews(item,'Tool')).toEqual([])
  }
})

it('mirrors only declared navigation commands of the active extension view', () => {
  const nav = {group:'navigation@2', when:'view == review.panel',command:'review.profile'}
  const contributions = {
    commands:[{command:'review.profile',title:'Profile'}, {command:'review.refresh',title:{value:'Refresh'}}, {command:'_hidden', title:'Hidden'}],
    menus:{'view/title':[
      nav, nav, {...nav,command:'missing'}, {...nav,command:'_hidden'},
      {...nav,command:'review.refresh',when:"view == 'review.panel' && ready"}
    ]}
  }
  expect(viewActions(contributions, 'review.panel')).toEqual(['Profile','Refresh'])
  expect(viewActions(contributions, 'other.panel')).toEqual([])
  expect(viewActions({...contributions,menus:{'view/title':[{...nav,group:'other'}]}},'review.panel')).toEqual([])
})

it('resolves localized sidebar and action labels while keeping the original view ID', () => {
  const c = {
    viewsContainers: { activitybar: [{ id: 'tools', title: '%tools%' }] },
    views: { tools: [{ id: 'review.panel', name: '%panel%', type: 'webview' }] },
    commands: [{ command: 'review.open', title: { value: '%action%' } }],
    menus: { 'view/title': [{ command: 'review.open', group: 'navigation', when: 'view == review.panel' }] }
  }
  const labels = { tools: { message: 'Tools' }, panel: 'Review', action: 'Open' }
  expect(sidebarViews(c, 'Fallback', labels)).toEqual([{ id: 'review.panel', title: 'Tools · Review', actions: ['Open'] }])
})
