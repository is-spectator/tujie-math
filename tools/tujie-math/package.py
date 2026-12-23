#!/usr/bin/env python3
"""Build the standalone Codex / WorkBuddy skill or a Xiaohongshu RED Skill."""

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
    "scripts/bailian.mjs",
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

RED_INSTALL = """# 图解数学小学版 · RED Skill

从小红书笔记获取 Skill 后，在支持读取图片、执行本地脚本的 AI 助手中安装。需要 Node.js 22.13 或更新版本，无需另装依赖。上传试卷前请遮挡姓名、学校等个人信息。

> 把这份小学数学试卷的印刷题干做成离线图解课程，忽略卷上的作答。请把看不清或暂时无法讲解的题目单独列出。

默认选用百炼 Plus 模型 `qwen-audio-3.1-tts-plus` 和龙安风悦音色 `longanfengyue_v3.1`，按原速播放。课件嵌入全部录音。优先沿用本机百炼设置，无本机配置时使用作者提供的限额配音服务。共享模式向 primary-math.clyna.ai 发送脱敏后的旁白，由其调用阿里云百炼。旁白含题中数字和称呼，请先移除身份信息。音频嵌入 HTML，播放不需要联网。若不希望发送旁白，请在生成前告诉助手“只用本机朗读”，或显式使用 `--local-only`。百炼不可用时会停止导出，不会自动切换成本机朗读。

如需自己的百炼账号，可在本机配置 `DASHSCOPE_API_KEY`，用 `--tts bailian` 导出。请勿在聊天或课件中填写密钥。可以用 `TUJIE_BAILIAN_VOICE` 指定已获授权且与所选模型匹配的复刻音色。

在本目录运行以下命令可离线检查 8 道分数示例题。

```sh
node scripts/lesson.js --input references/eight-fraction-worksheet-plan.json --check
```

许可证见 LICENSE.txt 和 THIRD_PARTY_NOTICES.md。
"""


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


def redskill_files(files: dict[str, bytes]) -> dict[str, bytes]:
    # SkillHub filters out .mjs, .yaml and extensionless files from uploaded ZIPs.
    manifest = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    red = {}
    for name, data in files.items():
        if name == "agents/openai.yaml":
            continue
        if name == "LICENSE":
            name = "LICENSE.txt"
        elif name == "INSTALL.md":
            data = RED_INSTALL.encode("utf-8")
        elif name == "SKILL.md":
            header, body = data.split(b"\n---\n", 1)
            header = re.sub(rb"\nversion:[^\n]*", b"", header)
            data = header + f"\nversion: {manifest['version']}\n---\n".encode() + body
        if name.endswith((".mjs", ".md")):
            data = data.replace(b".mjs", b".js")
        red[name.replace(".mjs", ".js")] = data
    module = {"type": "module", "private": True, "engines": {"node": manifest["engines"]["node"]}}
    red["scripts/package.json"] = (json.dumps(module) + "\n").encode()
    return red


def package(output_dir: Path, redskill: bool = False) -> dict[str, object]:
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

    # Never collect arbitrary files from the working directory (keys, TTS audio, etc.).
    files = {name: (SKILL / name).read_bytes() for name in FILES}
    if redskill:
        files = redskill_files(files)
    prefix = "" if redskill else "tujie-math/"
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / ("tujie-math-redskill.zip" if redskill else "tujie-math-skill.zip")
    pending = output_dir / f".{target.name}.tmp"
    with zipfile.ZipFile(pending, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in files.items():
            info = zipfile.ZipInfo(prefix + name, (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    pending.replace(target)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    checksum = target.with_suffix(".sha256")
    checksum.write_text(f"{digest}  {target.name}\n", encoding="ascii")
    return {"archive": str(target), "sha256": digest, "bytes": target.stat().st_size, "files": len(files)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--redskill", action="store_true", help="Build the Xiaohongshu RED Skill ZIP")
    parser.add_argument("--output-dir", type=Path)
    args = parser.parse_args()
    output = args.output_dir or ROOT / "dist" / ("redskill" if args.redskill else "tujie-math")
    print(json.dumps(package(output.expanduser().resolve(), args.redskill), ensure_ascii=False))
