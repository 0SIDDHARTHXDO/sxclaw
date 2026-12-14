export type FormSize = {width:number; height:number}
export const dockSides = ['None','Top','Bottom','Left','Right','Fill'] as const
type Dock = typeof dockSides[number]
export type FormPolicy = {
  order:number
  dock?:Dock
  anchors?:string[]
  managed?:boolean
}
type Bounds = FormSize & {left:number; top:number}
type Item = Bounds & FormPolicy & {name:string; parent:string|null; x:number; y:number}

export function clientSize(source:string):FormSize|null {
  if (source.length > 512000) return null
  const sizes = [...source.matchAll(/^[ \t]*(?:this\.)?ClientSize\s*=\s*new\s+(?:(?:global::)?System\.Drawing\.)?Size\(\s*(\d{1,4})\s*,\s*(\d{1,4})\s*\)\s*;/gmu)]
  if (sizes.length!==1) return null
  const width=Number(sizes[0]![1]), height=Number(sizes[0]![2])
  return width>0 && height>0 && width<=4096 && height<=4096 ? {width,height} : null
}

const anchorPart = /^(?:(?:global::)?System\.Windows\.Forms\.)?AnchorStyles\.(Top|Left|Bottom|Right|None)$/u
const dockPart = /^(?:(?:global::)?System\.Windows\.Forms\.)?DockStyle\.(Top|Bottom|Left|Right|Fill|None)$/u
export function layoutRules(source:string){
  const rules=new Map<string, Omit<FormPolicy,'order'>>()
  if (source.length > 512000) return rules
  for(const hit of source.matchAll(/^[ \t]*(?:this\.)?(\w+)\.(Anchor|Dock)\s*=\s*([^;]{1,600});/gmu)){
    const name=hit[1]!, value=hit[3]!.trim()
    if(rules.has(name)){rules.set(name,{managed:true});continue}
    if(hit[2]==='Dock'){
      const dock=dockPart.exec(value)?.[1] as Dock|undefined
      rules.set(name,dock ? {dock} : {managed:true})
    }else{
      const parts=value.replace(/^\(+(?:(?:global::)?System\.Windows\.Forms\.)?AnchorStyles\)/u,'')
        .replace(/[()]/gu,'').split('|').map(v=>anchorPart.exec(v.trim())?.[1])
      rules.set(name,parts.every(Boolean) ? {anchors:parts as string[]} : {managed:true})
    }
  }
  return rules
}

// Windows Forms docks siblings in reverse Controls collection order.
// The original rectangles stay untouched so a preview never becomes a source edit.
export function resizeLayout<T extends Item>(items:T[], original:FormSize, size:FormSize):T[] {
  const groups=new Map<string|null,T[]>()
  for(const item of items){
    const list=groups.get(item.parent) ?? []
    list.push(item)
    groups.set(item.parent,list)
  }
  const placed=new Map<string,T>()
  function visit(name:string|null, base:FormSize, area:Bounds) {
    const siblings=groups.get(name)
    if(!siblings)return
    const space={...area}
    const dx=area.width-base.width, dy=area.height-base.height
    for(const item of siblings.sort((a,b)=>b.order-a.order)){
      const next={...item}
      if(item.dock && item.dock!=='None'){
        next.left=space.left
        next.top=space.top
        switch(item.dock){
          case 'Fill': Object.assign(next,space);break
          case 'Top': case 'Bottom':
            next.width=space.width
            space.height=Math.max(0,space.height-item.height)
            if(item.dock==='Top') space.top+=item.height
            else next.top+=space.height
            break
          case 'Left': case 'Right':
            next.height=space.height
            space.width=Math.max(0,space.width-item.width)
            if(item.dock==='Left') space.left+=item.width
            else next.left+=space.width
        }
      }else{
        const anchors=item.anchors ?? ['Top','Left']
        const left=anchors.includes('Left'), right=anchors.includes('Right')
        const top=anchors.includes('Top'), bottom=anchors.includes('Bottom')
        next.left=area.left+item.x+(left?0:right?dx:Math.trunc(dx/2))
        next.top=area.top+item.y+(top?0:bottom?dy:Math.trunc(dy/2))
        if(left && right)next.width=Math.max(0,item.width+dx)
        if(top && bottom)next.height=Math.max(0,item.height+dy)
      }
      placed.set(item.name,next)
      visit(item.name,item,next)
    }
  }
  visit(null,original,{...size,left:0,top:0})
  return items.map(item=>placed.get(item.name) ?? item)
}
