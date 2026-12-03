"""Build the optional, deterministic Cook Control bundle, not an integration release."""

import argparse
import ast
import json
import re
import subprocess
from functools import lru_cache
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
VERSION = "1.4.1"
WEB = "www/inkbird-int"
BACKEND = "custom_components/inkbird_cook_control"
ENTRY = "inkbird-int-cook-control.js"
UI_REVISION = VERSION
MODULE_PINS = {
    ENTRY: UI_REVISION,
    "inkbird-cook-panel.js": UI_REVISION,
    "inkbird-cooking.mjs": UI_REVISION,
    "inkbird-cook-compare.mjs": UI_REVISION,
    "inkbird-cook-visuals.mjs": VERSION,
    "inkbird-cook-presets.mjs": VERSION,
    "inkbird-cook-equipment.mjs": VERSION,
    "inkbird-cook-session.mjs": VERSION,
    "inkbird-cook-settings.mjs": VERSION,
    "inkbird-int-cook-model.mjs": VERSION,
}
RESOURCE = f"/local/inkbird-int/{ENTRY}?v={UI_REVISION}"
BASE = {
    "packages/inkbird_bbq.yaml": "packages/inkbird_bbq.yaml",
    "www/inkbird-int/cook-base-v1.4.3.js": "www/inkbird-int/cook-base-v1.4.3.js",
    "www/inkbird-int/inkbird-int-cook-model.mjs": "www/inkbird-int/inkbird-int-cook-model.mjs",
    "custom_components/inkbird_cook_control/services.yaml": "custom_components/inkbird_cook_control/services.yaml",
    "custom_components/inkbird_cook_control/manifest.json": "custom_components/inkbird_cook_control/manifest.json",
    "dashboard.yaml": "cook-control/dashboard.yaml",
    "README.md": "cook-control/README.md",
    "README.it.md": "cook-control/README.it.md",
    "VALIDATION.md": "cook-control/VALIDATION.md",
    "PROBE_LIMITS.md": "cook-control/PROBE_LIMITS.md",
    "PROBE_LIMITS_VARIANTS.md": "cook-control/PROBE_LIMITS_VARIANTS.md",
    "THIRD_PARTY_NOTICES.md": "cook-control/THIRD_PARTY_NOTICES.md",
    "LICENSE.remb0": "cook-control/LICENSE.remb0",
    "LICENSE.boris": "cook-control/LICENSE.boris",
}


def source_file(root, source):
    path = root / source
    if path.resolve() != path or not path.is_file():
        raise ValueError(f"Missing or redirected bundle input: {source}")
    return path


@lru_cache(maxsize=64)
def module_requests(code):
    """Ask the JS parser for static import/export declarations; never link or evaluate."""
    parser = (
        "const vm=require('node:vm'),fs=require('node:fs');"
        "const mod=new vm.SourceTextModule(fs.readFileSync(0,'utf8'));"
        "process.stdout.write(JSON.stringify(mod.dependencySpecifiers))"
    )
    run = subprocess.run(
        ["node", "--no-warnings", "--experimental-vm-modules", "-e", parser],
        input=code,
        encoding="utf-8",
        capture_output=True,
        check=True,
    )
    return tuple(json.loads(run.stdout))


def files(root=ROOT):
    """Include explicit assets and local static imports, not every file in www."""
    entries = BASE.copy()
    todo = [f"{WEB}/{ENTRY}", f"{BACKEND}/__init__.py"]
    while todo:
        source = todo.pop()
        if source in entries:
            continue
        code = source_file(root, source).read_text(encoding="utf-8")
        entries[source] = source
        if source.endswith(".py"):
            for node in ast.walk(ast.parse(code)):
                if isinstance(node, ast.ImportFrom) and node.level:
                    names = [node.module] if node.module else [alias.name for alias in node.names]
                    for name in names:
                        if node.level != 1 or not re.fullmatch(r"[a-z][a-z0-9_]*", name):
                            raise ValueError(f"Unsupported backend import in {source}: {name}")
                        todo.append(f"{BACKEND}/{name}.py")
        else:
            # Only static, same-directory ES imports are supported by this bundle.
            for spec in module_requests(code):
                match = re.fullmatch(r"\./(inkbird-[a-z0-9-]+\.m?js)\?v=([a-z0-9.-]+)", spec)
                if not match or match[2] != MODULE_PINS.get(match[1]):
                    raise ValueError(f"Expected bundled local import with pinned revision in {source}: {spec}")
                todo.append(f"{WEB}/{match[1]}")
    missing = {f"{WEB}/{name}" for name in MODULE_PINS} - entries.keys()
    if missing:
        raise ValueError(f"Missing pinned UI modules in bundle: {sorted(missing)}")
    return entries


# Existing local tools inspect FILES to enumerate the package without writing it.
FILES = files()


def build(output):
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    entries = [(source_file(ROOT, source), dest) for source, dest in sorted(files().items())]
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        for path, destination in entries:
            info = ZipInfo(destination, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, path.read_bytes())
        info = ZipInfo("cook-control/LICENSE.integration", date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        archive.writestr(info, (ROOT.parents[1] / "LICENSE").read_bytes())
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(f"inkbird-cook-control-{VERSION}.zip"))
    print(build(parser.parse_args().output))
