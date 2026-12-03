"""Bundle full module license/notice files from installed dependencies."""
from pathlib import Path
import json
import subprocess

root = Path(__file__).resolve().parent.parent
raw = subprocess.check_output(["go", "list", "-deps", "-json", "./server"], cwd=root, text=True)
decoder = json.JSONDecoder()
parts = []
count = 0
seen = set()
while raw.strip():
    package, end = decoder.raw_decode(raw.lstrip())
    raw = raw.lstrip()[end:]
    module = package.get("Module")
    if not module or module.get("Main") or module["Path"] in seen:
        continue
    seen.add(module["Path"])
    count += 1
    directory = Path(module.get("Dir", ""))
    found = []
    if directory.is_dir():
        for path in directory.iterdir():
            if path.is_file() and path.name.upper().startswith(("LICENSE", "LICENCE", "NOTICE", "COPYING", "COPYRIGHT")):
                found.append(path)
    if not found:
        raise SystemExit(f"Missing license files: {module['Path']}")
    parts.append(f"\n{'='*78}\n{module['Path']} {module['Version']}\n")
    for path in sorted(found):
        parts.append(f"\n--- {path.name} ---\n{path.read_text(errors='replace')}\n")
(root/"dist").mkdir(exist_ok=True)
(root/"dist/GO-LICENSES.txt").write_text("".join(parts))
npm = []
for package in ["phaser", "eventemitter3"]:
    directory = root/"node_modules"/package
    license_file = next((p for p in directory.iterdir() if p.is_file() and p.name.lower().startswith("license")), None)
    if license_file is None:
        raise SystemExit(f"Missing npm license: {package}")
    npm.append(f"\n{package}\n{license_file.read_text()}\n")
(root/"dist/NPM-LICENSES.txt").write_text("".join(npm))
print(f"Retained license/notice files for {count} Go modules and 2 JavaScript libraries.")
