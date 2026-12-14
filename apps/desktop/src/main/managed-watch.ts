// A watch never invokes the debuggee. Use only scalars sampled at the current stop.
type Value=boolean|bigint
const precedence=new Map([['||',1],['&&',2],['|',3],['^',4],['&',5],['==',6],['!=',6],
  ['<',7],['<=',7],['>',7],['>=',7],['+',8],['-',8],['*',9],['/',9],['%',9]])
function integer(value:Value){
  if(typeof value!=='bigint')throw Error('Use integers for arithmetic.')
  return value
}
function bounded(n:bigint){
  if(n<-(1n<<63n)||n>(1n<<64n)-1n)throw Error('Value outside the supported 64-bit range.')
  return n
}
function binary(a:Value,op:string,b:Value):Value{
  if(op==='=='||op==='!='){
    if(typeof a!==typeof b)throw Error('Compare values of the same type.')
    return op==='=='?a===b:a!==b
  }
  if(op==='&&'||op==='||'){
    if(typeof a!=='boolean'||typeof b!=='boolean')throw Error('Logical operators require Boolean values.')
    return op==='&&'?a&&b:a||b
  }
  if(typeof a==='boolean'&&typeof b==='boolean'){
    if(op==='&')return a&&b
    if(op==='|')return a||b
    if(op==='^')return a!==b
  }
  const x=integer(a),y=integer(b)
  if(y===0n && (op==='%'||op==='/'))throw Error('Cannot divide by zero.')
  switch(op){
    case '&':return bounded(x&y)
    case '|':return bounded(x|y)
    case '^':return bounded(x^y)
    case '+':return bounded(x+y)
    case '-':return bounded(x-y)
    case '*':return bounded(x*y)
    case '/':return bounded(x/y)
    case '%':return x%y
    case '<':return x<y
    case '<=':return x<=y
    case '>':return x>y
    case '>=':return x>=y
    default:throw Error('Unsupported operator.')
  }
}
export function watchScalar(expression:string,variables:readonly {name:string;value:string}[]){
  const direct=variables.find(v=>v.name===expression.trim())
  if(direct)return direct.value
  const unsupported='Use visible scalars, fields or captured array elements with integer arithmetic and comparisons.'
  const tokens=expression.match(/[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*|\[\d+\])?|0[xX][a-fA-F0-9]+|\d+|==|!=|<=|>=|&&|\|\||\S/gu)??[]
  if(tokens.length>128)throw Error('Simplify the watch expression.')
  let pos=0
  function term(active:boolean):Value{
    const token=tokens[pos++]
    if(!token)throw Error(unsupported)
    if(token==='('){
      const result=parse(1,active)
      if(tokens[pos++]!==')')throw Error('Missing closing parenthesis.')
      return result
    }
    if(token==='-'){
      const value=term(active)
      return active?bounded(-integer(value)):0n
    }
    if(token==='!'){
      const v=term(active)
      if(!active)return false
      if(typeof v!=='boolean')throw Error('Use ! with a Boolean.')
      return !v
    }
    if(!active){
      if(!/^(?:[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*|\[\d+\])?|0[xX][a-fA-F0-9]+|\d+)$/u.test(token))throw Error(unsupported)
      return false
    }
    if(/^0[xX][a-fA-F0-9]{1,16}$/u.test(token))return bounded(BigInt(token))
    const value=variables.find(v=>v.name===token)?.value??token
    if(/^(?:true|false)$/iu.test(value))return value.toLowerCase()==='true'
    if(!/^-?\d{1,20}$/u.test(value))throw Error(unsupported)
    return bounded(BigInt(value))
  }
  function parse(min:number,active=true):Value{
    let a=term(active)
    while(pos<tokens.length){
      const op=tokens[pos]!
      const p=precedence.get(op)
      if(!p || p<min)break
      pos++
      // Parse skipped branches for syntax without reading absent locals,
      // indexing a missing value or dividing by a guarded zero.
      const skip=!active || (op==='&&' && a===false) || (op==='||' && a===true)
      const b=parse(p+1,!skip)
      if(!skip)a=binary(a,op,b)
    }
    return a
  }
  const result=parse(1)
  if(pos!==tokens.length)throw Error(unsupported)
  return String(result)
}
