import {useEffect,useRef,useState} from 'react'

const limit=4_194_304

/** Max channel difference per pixel, premultiplied to ignore invisible RGB. */
export function compareRGBA(a:Uint8ClampedArray,b:Uint8ClampedArray,width:number,height:number,tolerance:number){
  if(![width,height,tolerance].every(Number.isSafeInteger)||width<1||height<1||width*height>limit||
     a.length!==width*height*4||a.length!==b.length||tolerance<0||tolerance>255)throw Error('Invalid image dimensions or tolerance.')
  let left=width,top=height,right=-1,bottom=-1,count=0,peak=0
  const pixels=new Uint8ClampedArray(a.length)
  for(let i=0;i<a.length;i+=4){
    const aa=a[i+3]!,ba=b[i+3]!
    let d=Math.abs(aa-ba)
    for(let c=0;c<3;c++)d=Math.max(d,Math.round(Math.abs(a[i+c]!*aa-b[i+c]!*ba)/255))
    peak=Math.max(peak,d)
    if(d>tolerance){
      count++
      const x=(i/4)%width,y=Math.floor(i/4/width)
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
      pixels[i]=255;pixels[i+1]=85;pixels[i+2]=112;pixels[i+3]=255
    }else{
      const gray=Math.round((a[i]!+a[i+1]!+a[i+2]!)/3)
      pixels[i]=pixels[i+1]=pixels[i+2]=gray
      pixels[i+3]=Math.round(aa*.35)
    }
  }
  return {count,peak,pixels,bounds:count?{left,top,right,bottom}:null}
}
export function PixelDiff({current,baseline}:{current:string;baseline:string}){
  const [threshold,setThreshold]=useState(0)
  const [result,show]=useState('')
  const output=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    let disposed=false
    const target=output.current!
    target.width=0
    show('Comparing…')
    const timer=setTimeout(async()=>{
      try{
        const read=async(src:string)=>{
          const img=new Image()
          img.src='data:image/png;base64,'+src
          await img.decode()
          const w=img.naturalWidth,h=img.naturalHeight
          if(w*h>limit||Math.max(w,h)>8192)throw Error('Use images up to 4 megapixels and 8192 pixels on either side.')
          if(disposed)throw Error()
          const canvas=document.createElement('canvas')
          canvas.width=w;canvas.height=h
          const ctx=canvas.getContext('2d')!
          ctx.drawImage(img,0,0)
          return ctx.getImageData(0,0,w,h)
        }
        const [a,b]=await Promise.all([read(current),read(baseline)])
        if(disposed)return
        if(a.width!==b.width||a.height!==b.height)throw Error('Render both images at the same size.')
        const diff=compareRGBA(a.data,b.data,a.width,a.height,threshold)
        target.width=a.width;target.height=a.height
        target.getContext('2d')!.putImageData(new ImageData(diff.pixels,a.width,a.height),0,0)
        const box=diff.bounds
        show(diff.count.toLocaleString()+' changed pixels · '+(100*diff.count/(a.width*a.height)).toFixed(3)+'% · Peak '+diff.peak+
          (box?' · Bounds ('+box.left+', '+box.top+') – ('+box.right+', '+box.bottom+')':''))
      }catch(e){if(!disposed)show(e instanceof Error&&e.message?e.message:'Unable to compare this pair.')}
    },90)
    return ()=>{disposed=true;clearTimeout(timer)}
  },[current,baseline,threshold])
  return <div className="sx-pixel-diff">
    <label>Channel tolerance · {threshold}
      <input type="range" min="0" max="255" value={threshold} aria-label="Channel tolerance" onChange={e=>setThreshold(Number(e.target.value))}/>
    </label>
    <div role="status">{result}</div>
    <canvas ref={output} aria-label="Changed pixels in pink"/>
  </div>
}
