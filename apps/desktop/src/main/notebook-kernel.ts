// The managed task owns this driver and its kernel. Only the main process
// supplies code, taken from a hash-checked cell on disk.
export const notebookDriver = String.raw`
import os, sys, time, json, queue, ast
from pathlib import Path
from jupyter_client import KernelManager

folder = Path(__file__).parent
km = KernelManager(kernel_name='python3')
km.kernel_spec.argv = [sys.executable, '-m', 'ipykernel_launcher', '-f', '{connection_file}']
km.start_kernel(cwd=os.getcwd())
client = km.blocking_client()
client.start_channels()

def run(source):
    req = client.execute(source, allow_stdin=False, stop_on_error=True,
        user_expressions={'names': "sorted(k[:120] for k in globals() if not k.startswith('_') and k not in ('In','Out','exit','quit','get_ipython','open'))[:100]"})
    result = {'status':'done','text':''}
    # Do not interrupt Python during startup or before this request is executing.
    started = False
    while True:
        signal = folder / 'interrupt'
        if started and signal.exists():
            signal.unlink(missing_ok=True)
            km.interrupt_kernel()
        try:
            message = client.get_iopub_msg(timeout=0.15)
        except queue.Empty:
            if not km.is_alive(): raise RuntimeError('Kernel exited')
            continue
        if message.get('parent_header',{}).get('msg_id') != req: continue
        kind, body = message['msg_type'], message['content']
        if kind == 'execute_input': started = True
        if kind == 'status' and body.get('execution_state') == 'idle': break
        if kind == 'clear_output':
            result['text'] = ''
            result.pop('png',None)
        if kind == 'stream':
            result['text'] += body.get('text','')
        if kind in ('execute_result','display_data','update_display_data'):
            data = body.get('data',{})
            result['text'] += data.get('text/plain','') + '\n'
            png = data.get('image/png')
            if isinstance(png,str) and len(png)<=1500000: result['png'] = png
        if kind == 'error':
            result['status'] = 'error'
            result['text'] += body.get('ename','Error') + ': ' + body.get('evalue','')
        if len(result['text'])>32000: result['text']='[Earlier output omitted]\n'+result['text'][-31000:]
    while True:
        reply = client.get_shell_msg(timeout=10)
        if reply.get('parent_header',{}).get('msg_id') == req: break
    body = reply['content']
    if body.get('status') != 'ok': result['status']='error'
    result['count']=body.get('execution_count',0)
    names = body.get('user_expressions',{}).get('names',{}).get('data',{}).get('text/plain','[]')
    try: result['variables'] = [s[:60] for s in ast.literal_eval(names) if isinstance(s,str)][:100]
    except Exception: result['variables'] = []
    return result

try:
    client.wait_for_ready(timeout=45)
    idle = time.monotonic()
    while time.monotonic()-idle < 600:
        request = folder / 'request.json'
        if not request.exists():
            time.sleep(0.08)
            continue
        code = json.loads(request.read_text(encoding='utf8'))
        request.unlink()
        answer = run(code)
        temp = folder / 'answer.tmp'
        temp.write_text(json.dumps(answer),encoding='utf8')
        temp.replace(folder / 'answer.json')
        idle = time.monotonic()
finally:
    client.stop_channels()
    km.shutdown_kernel(now=True)
`
