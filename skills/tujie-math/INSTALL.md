# 安装图解数学 Skill

需要 Node.js 22.13 或更新版本。无需数据库或项目源码。默认在导出时用百炼预录旁白，课件可离线播放。

## 百炼配音

正常使用无需指定配音参数。本机设置优先，未设置时有 `DASHSCOPE_API_KEY` 会使用个人百炼账号，否则请求限额共享配音。共享模式将脱敏的讲解旁白和练习提示发送给 primary-math.clyna.ai，由该服务调用百炼。请移除真实称呼等个人信息。合成失败会停止导出。只有明确要求在本机朗读时才使用 `--local-only`。

使用自己的百炼账号时，在运行环境中配置北京地域的 `DASHSCOPE_API_KEY`，使用 `--tts bailian`，费用由该账号承担。Mac 也可沿用图解数学原有的钥匙串凭据。默认选用百炼 Plus 模型 `qwen-audio-3.1-tts-plus` 和龙安风悦音色 `longanfengyue_v3.1`，按原速播放。可设置 `TUJIE_BAILIAN_VOICE` 使用已获授权的百炼音色，`TUJIE_BAILIAN_MODEL` 须与创建音色时一致，支持 `qwen-audio-3.1-tts-flash` 与 `qwen-audio-3.1-tts-plus`。北京专属业务空间可填 `TUJIE_BAILIAN_WORKSPACE`。不要把密钥填在聊天或安装包里。

可在 `~/.tujie-math/voice.json` 写入 `{"tts":"bailian"}` 作为此用户的默认偏好，也可选择 `sponsored`。命令行 `--tts` 优先，其次为环境变量 `TUJIE_TTS`、本机偏好、上述默认值。校验和导出不要更改配音参数。导出报告中 `audio.embedded=true` 代表录音已嵌入。直连时 `audio.model`、`audio.voice` 给出实际使用的模型和音色。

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
