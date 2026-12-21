#!/usr/bin/env python3
"""Build the standalone Codex / WorkBuddy skill from the public CLI."""

from __future__ import annotations

import argparse
import hashlib
import json
import posixpath
import re
from pathlib import Path
from shutil import copyfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "tujie-math"
RUNTIME_FILES = (
    "assets/player.html",
    "scripts/compile.mjs",
    "scripts/fraction-core.mjs",
    "scripts/fraction-values.mjs",
    "scripts/fractions.mjs",
    "scripts/lesson.mjs",
    "scripts/themes.mjs",
)
SKILL_FILES = (
    "SKILL.md",
    "INSTALL.md",
    "agents/openai.yaml",
    "references/fractions.md",
    "references/plan-format.md",
    "references/eight-fraction-worksheet-plan.json",
)
LEGAL_FILES = ("LICENSE", "THIRD_PARTY_NOTICES.md")
FILES = SKILL_FILES + RUNTIME_FILES + LEGAL_FILES


def sync_skill() -> None:
    for name in RUNTIME_FILES + LEGAL_FILES:
        source = ROOT / name
        target = SKILL / name
        if not source.is_file() or source.is_symlink():
            raise ValueError(f"Missing or unsafe tool file: {name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        copyfile(source, target)
    sample = ROOT / "examples" / "eight-fraction-worksheet-plan.json"
    if not sample.is_file() or sample.is_symlink():
        raise ValueError("Missing or unsafe eight-question sample")
    copyfile(sample, SKILL / "references" / sample.name)


def package(output_dir: Path) -> dict[str, object]:
    sync_skill()
    for name in FILES:
        file = SKILL / name
        if not file.is_file() or file.is_symlink():
            raise ValueError(f"Missing or unsafe skill file: {name}")
        if name.endswith(".mjs"):
            source = file.read_text(encoding="utf-8")
            for relative in re.findall(r"\bfrom\s+['\"](\.[^'\"]+)['\"]", source):
                imported = posixpath.normpath(posixpath.join(posixpath.dirname(name), relative))
                if imported not in FILES:
                    raise ValueError(f"Skill script imports a file outside the package: {name} -> {relative}")
    entry = (SKILL / "SKILL.md").read_text(encoding="utf-8")
    if not entry.startswith("---\nname: tujie-math\n") or "[TODO" in entry:
        raise ValueError("SKILL.md has an invalid or unfinished entry point")
    player = (SKILL / "assets/player.html").read_text(encoding="utf-8")
    if (not player.startswith('<!-- Public math-studio offline player; source SHA-256 ') or
            player.count('id="lesson-data">{}</script>') != 1 or
            player.count('<!-- PLAYER_TEMPLATE_NOTICE_START -->') != 1 or
            player.count('<!-- PLAYER_TEMPLATE_NOTICE_END -->') != 1 or
            "connect-src 'none'" not in player or
            "form-action 'none'" not in player or
            "script-src 'sha256-" not in player or
            not all(marker in player for marker in ("动画讲解", "解题思路", "举一反三", "fraction-motion")) or
            "亲子体验卷" in player or
            "bankId" in player):
        raise ValueError("Public offline player failed its packaging check")

    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / "tujie-math-skill.zip"
    pending = output_dir / ".tujie-math-skill.zip.tmp"
    with zipfile.ZipFile(pending, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in FILES:
            info = zipfile.ZipInfo(f"tujie-math/{name}", (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, (SKILL / name).read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    pending.replace(target)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    checksum = output_dir / "tujie-math-skill.sha256"
    checksum.write_text(f"{digest}  {target.name}\n", encoding="ascii")
    return {"archive": str(target), "sha256": digest, "bytes": target.stat().st_size, "files": len(FILES)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "dist" / "tujie-math")
    args = parser.parse_args()
    print(json.dumps(package(args.output_dir.expanduser().resolve()), ensure_ascii=False))
