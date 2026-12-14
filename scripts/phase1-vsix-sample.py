"""Download a bounded sample of public declarative VSIX files for offline QA. Never extract or execute publishers' code."""
import concurrent.futures, hashlib, io, json, pathlib, re, sys, urllib.parse, urllib.request, zipfile

dest = pathlib.Path(sys.argv[1])
dest.mkdir(exist_ok=True, parents=True)

def read(url, limit):
    if urllib.parse.urlsplit(url).hostname != "open-vsx.org" or not url.startswith("https://open-vsx.org/api/"):
        raise ValueError("Unsupported registry")
    with urllib.request.urlopen(url, timeout=25) as response:
        if not response.url.startswith("https://") or int(response.headers.get("Content-Length",0)) > limit:
            raise ValueError("Unexpected archive")
        data = response.read(limit+1)
        if len(data)>limit: raise ValueError("Size limit")
        return data

def fetch(entry):
    try:
        key = (entry["namespace"]+"."+entry["name"]).lower()
        if not re.fullmatch(r"[a-z0-9_-]+\.[a-z0-9_.-]+",key): return
        path = dest / (key+".vsix")
        raw = path.read_bytes() if path.exists() else read(entry["files"]["download"], 4*1024*1024)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if z.getinfo('extension/package.json').file_size>512*1024: return
            pkg=json.loads(z.read('extension/package.json').decode('utf-8-sig'))
        if (pkg.get('main') or pkg.get('browser') or 'sxclaw' in pkg or
                (pkg["publisher"]+"."+pkg["name"]).lower()!=key): return
        kinds=[k for k in ['themes','snippets','grammars'] if pkg.get('contributes',{}).get(k)]
        if not kinds: return
        path.write_bytes(raw)
        return dict(id=key,version=pkg['version'],kinds=kinds,sha256=hashlib.sha256(raw).hexdigest())
    except (KeyError, OSError, ValueError, zipfile.BadZipFile, AttributeError):
        return

entries={}
for category,offset in [('Themes',0),('Snippets',0),('Programming Languages',0),('Themes',100),('Snippets',100),('Themes',200)]:
    url='https://open-vsx.org/api/-/search?'+urllib.parse.urlencode(dict(category=category,offset=offset,size=100,sortBy='downloadCount',sortOrder='desc'))
    for entry in json.loads(read(url,4000000))["extensions"]:
        entries[entry['namespace']+'.'+entry['name']]=entry
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
    items=[item for item in pool.map(fetch,entries.values()) if item]
(dest/'sample.json').write_text(json.dumps(items,indent=2),encoding='utf-8')
print(len(items),'declarative packages')
