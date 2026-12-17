"""Build the sample in a new folder, generate a million stock movements and verify both configurations."""
from pathlib import Path
from collections import defaultdict
from subprocess import run
import shutil
import sys

target = Path(sys.argv[1]).resolve()
target.mkdir()
for file in Path(__file__).resolve().parent.iterdir():
    if file.suffix in {'.cs','.cpp','.csproj'} or file.name == 'CMakeLists.txt':
        shutil.copy2(file, target / file.name)

def build(*args):
    run(args, check=True, cwd=target, timeout=300)

build('cmake','-S','.','-B','build','-G','Visual Studio 17 2022','-A','x64')
valid = target / 'Warehouse ledger 2026.csv'
broken = target / 'Invalid.csv'
balances = defaultdict(int)
header = 'warehouse,sku,change\n'
with valid.open('w',encoding='utf-8-sig') as output:
    output.write(header)
    for i in range(1_000_000):
        site = i % 37 + 1
        sku = (i*137) % 2003 + 1
        qty = ((i*11+17)%41)-20
        balances[site,sku] += qty
        output.write(f'{site},{sku},{qty}\n')
expected = (f'Rows 1000000 | Stock positions {len(balances)} | Units {sum(balances.values())}'
            f' | Negative positions {sum(v<0 for v in balances.values())}')

for config in ('Debug','Release'):
    build('cmake','--build','build','--config',config)
    build('dotnet','build','StockAudit.csproj','--configuration',config,'--disable-build-servers','-p:NuGetAudit=false')
    app = target/'bin'/config/'net10.0-windows'/'StockAudit.exe'
    def check(path, code, expected_message):
        result = run([app,path], capture_output=True,text=True,cwd=target,timeout=90)
        if result.returncode != code or result.stdout.strip() != expected_message:
            raise RuntimeError((code,result.returncode,result.stdout,result.stderr))
    check(valid,0,expected)
    check(target/'missing.csv',1,'Unable to read the file.')
    for invalid in ('1,2,20xyz','0,1,3','1,2,2147483648','x'*300,'1,2,','1,2,3,4'):
        broken.write_text(header+'1,2,45\n'+invalid+'\n',encoding='ascii')
        check(broken,2,'Invalid CSV at line 3. Expected warehouse,sku,change.')
    broken.write_bytes((header+'1,2,-5').encode('ascii'))
    check(broken,0,'Rows 1 | Stock positions 1 | Units -5 | Negative positions 1')
    print(config, expected, 'and 8 boundary checks passed',flush=True)
