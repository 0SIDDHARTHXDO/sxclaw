from pathlib import Path

path = Path("apps/renderer/src/components/PanelContent.tsx")
text = path.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")
path.write_text(text, encoding="utf-8", newline="\n")
print(f"normalized {len(text.splitlines())} lines")
