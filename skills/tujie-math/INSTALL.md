# 安装图解数学 Skill

需要 Node.js 22.13 或更新版本。此包不需要数据库、项目源码或模型 API Key。

## Codex

把 `tujie-math-skill.zip` 与 `tujie-math-skill.sha256` 放在同一目录，然后运行：

```sh
shasum -a 256 -c tujie-math-skill.sha256
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
unzip tujie-math-skill.zip -d "${CODEX_HOME:-$HOME/.codex}/skills"
```

若目标目录已有 `tujie-math`，先检查并备份它，再更新。重启 Codex 或重新加载 Skills 后，上传小学数学试卷并说：“用 `$tujie-math` 把这份试卷做成离线图解课程，不批改卷上作答。”课程内练习可以即时反馈。生成的 HTML 含题干与解法，分享前请检查隐私信息。

## WorkBuddy 桌面版

在「专家·技能·连接器 → 技能 → 添加技能 → 上传技能」选择同一个 `tujie-math-skill.zip`。导入后上传试卷照片或 PDF，并要求“用图解数学生成离线课程，不批改卷上作答”。需要当前模型支持查看图片或 PDF，以及本机有 Node.js 22.13 或更新版本。

此包支持 PDF、图片或文字试卷由 Agent 读取后编课；扫描质量和 Agent 可用的文档／图像工具决定识别效果。读不清的题目应列为待核对，不能猜测。许可见包内 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`。
