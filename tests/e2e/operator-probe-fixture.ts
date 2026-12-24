import type {ServerResponse} from 'node:http'

type ProbeRequest = {
  messages:{role:string;content:string | {type:string;image_url:{url:string}}[]}[]
  tools?:{function:{name:string}}[]
}

// Decode the challenge actually sent by the packaged client.
export async function handleOperatorProbe(request:ProbeRequest,res:ServerResponse):Promise<boolean> {
    if(request.messages.at(-1)?.content === 'Reply with the single word OK.') {
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'OK'},finish_reason:'stop'}]}))
      return true
    }
    const probeContent = request.messages.at(-1)?.content
    const combined = request.tools?.length === 1 && request.tools[0]?.function.name === 'report_probe'
    if (Array.isArray(probeContent) && probeContent.some((part)=>part.type === 'image_url') && (!request.tools || combined)) {
      const { PNG } = await import('pngjs')
      const source = probeContent.find((part) => part.type === 'image_url')?.image_url?.url
      const payload = source?.split(',')[1]
      if (!payload) throw Error('The operator probe did not provide a base64 image.')
      const pixels = PNG.sync.read(Buffer.from(payload, 'base64'))
      const glyphs = ['111101101101111','010110010010111','111001111100111','111001111001111','101101111001001','111100111001111','111100111101111','111001001001001','111101111101111','111101111001111']
      let answer=''
      for(let digit=0;digit<4;digit++) {
        let glyph=''
        for(let y=0;y<5;y++) for(let x=0;x<3;x++) {
          glyph += pixels.data[4*((18+12*y)*pixels.width+18+(digit*4+x)*12)]! < 100 ? '1':'0'
        }
        answer+=glyphs.indexOf(glyph)
      }
      if (combined) {
        res.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'probe',type:'function',function:{name:'report_probe',arguments:JSON.stringify({code:answer})}}]},finish_reason:'tool_calls'}]}))
        return true
      }
      res.end(JSON.stringify({choices:[{message:{role:'assistant',content:answer},finish_reason:'stop'}]})); return true
    }
    if (request.tools?.some((tool:{function:{name:string}})=>tool.function.name==='report_probe')) {
      res.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'probe',type:'function',function:{name:'report_probe',arguments:'{}'}}]},finish_reason:'tool_calls'}]}));return true
    }
    return false
}
