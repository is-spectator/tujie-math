# 图解数学课程生成器

把已核对的小学数学题目计划编译成单文件、可离线打开的 HTML 课程。课程沿用“图解数学”的动画讲解播放器，支持分数混合运算和小学数量关系题。

[下载 Codex / WorkBuddy 通用版](https://github.com/is-spectator/tujie-math/releases/latest/download/tujie-math-skill.zip) · [下载小红书 RED Skill](https://github.com/is-spectator/tujie-math/releases/latest/download/tujie-math-redskill.zip) · [版本说明与校验文件](https://github.com/is-spectator/tujie-math/releases/latest)

1.2.3 默认使用百炼龙安风悦。没有配置个人密钥或配音偏好时，生成课件会使用有额度限制的共享配音服务。请先删除旁白中的个人信息。录音会嵌入课件，播放时无需联网。

**[小学版在线体验](https://primary-math.clyna.ai/)**：可查看图解数学的小学题动画讲解示例。这里的开源工具生成本地 HTML；网页不是本工具的试卷上传入口。

## 两种用法

### 命令行工具

需要 Node.js 22.13 或更新版本。默认联网预录百炼旁白，导出后离线播放。

克隆仓库即可运行自带的虚构示例：

```sh
git clone https://github.com/is-spectator/tujie-math.git
cd tujie-math
npm install -g .
tujie-math --input examples/fraction-course-plan.json --check
tujie-math --input examples/fraction-course-plan.json --out lesson.html
```

`examples/eight-fraction-worksheet-plan.json` 是一份仅含印刷算式的八题计划，按六种运算结构编成课程；Skill ZIP 的 `references/` 也带有这份样例。可运行 `tujie-math --input examples/eight-fraction-worksheet-plan.json --check` 核对八题，再用 `--out eight-lessons.html` 导出并离线打开。

如果已有命令行工具压缩包，可在下载目录运行 `npm install -g ./tujie-math-1.2.3.tgz`，文件名以实际版本为准。安装后运行 `tujie-math --help` 核对版本和默认音色。源码仓库内还可直接运行 `node scripts/lesson.mjs`。`--input -` 从标准输入读取 JSON。`--check` 返回 JSON 校验报告；`--out` 生成新的 `.html` 文件，工具不会覆盖已有课件。报告有待核对题时退出码为 2，此时导出的 HTML 可能只包含已核对的部分题目。

命令行工具接收**教学计划 JSON**，不会直接识别图片或 PDF。[分数计划格式](skills/tujie-math/references/fractions.md)和[数量关系计划格式](skills/tujie-math/references/plan-format.md)列出了字段和示例。

### 选择讲解声音

| 参数 | 合成方式 | 费用 |
| --- | --- | --- |
| `--local-only` | 用本机中文语音朗读，可完全离线 | 无云端费用 |
| `--tts bailian` | 本机调用百炼，导出时嵌入音频 | 使用自己的账号 |
| `--tts sponsored` | 由图解数学的限额服务代调百炼 | 作者承担，无需安装者提供密钥 |

命令行参数优先，其次是环境变量 `TUJIE_TTS`、用户目录 `~/.tujie-math/voice.json` 中的 `{"tts":"bailian"}` 等偏好。两个包默认都用百炼。都未设置时，有 `DASHSCOPE_API_KEY` 的环境直连个人账号，否则使用共享配音服务。校验和导出时保持参数一致。`--check` 可离线预览音频段数和字数，只有 `--out` 会合成语音。报告中的 `audio.embedded=true` 表示音频已嵌入，离线听课无需密钥。

共享模式仅将脱敏后的旁白和互动提示发给 primary-math.clyna.ai 转交百炼。请先移除真实称呼。服务按北京时间预扣本批去重后的用量。每个 IP 每天最多 3000 字、120 句、8 批。全站每天最多 2 万字、800 句、80 批，每月最多 20 万字、8000 句、800 批。达到任一上限即暂停共享配音。每批最多 16 个六镜课段。共享服务无法使用时停止导出，不会自动改用本机语音或个人付费账号。仅在明确要求本机朗读时使用 `--local-only`。

自有账号使用北京地域 `DASHSCOPE_API_KEY` 或 Mac 图解数学已有的系统钥匙串凭据。需要业务空间域名时填写 `TUJIE_BAILIAN_WORKSPACE`。默认选用百炼 Plus 模型 `qwen-audio-3.1-tts-plus` 和龙安风悦音色 `longanfengyue_v3.1`，按原速播放。可用 `--voice` 或 `TUJIE_BAILIAN_VOICE` 指定已获授权的预设或复刻音色 ID，`TUJIE_BAILIAN_MODEL` 应与创建音色的目标模型一致，支持 `qwen-audio-3.1-tts-flash` 与 `qwen-audio-3.1-tts-plus`。详见[百炼语音合成文档](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-http-api)。请勿将密钥写入试卷或教学计划。

### Codex / WorkBuddy Skill

Skill 让支持视觉的 Agent 读取用户上传的试卷图片或 PDF，核对印刷题干，编写教学计划，再调用同一编译器导出课程。扫描不清的题会列为待核对，不应猜测。

从 [Releases](https://github.com/is-spectator/tujie-math/releases) 下载 `tujie-math-skill.zip` 和 `tujie-math-skill.sha256`。Codex 安装方法：

```sh
shasum -a 256 -c tujie-math-skill.sha256
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
unzip tujie-math-skill.zip -d "${CODEX_HOME:-$HOME/.codex}/skills"
```

重启或重新加载 Skills 后，上传试卷并说：“用 `$tujie-math` 把这份试卷做成离线图解课程，不批改卷上作答。”WorkBuddy 桌面版可在「专家·技能·连接器 → 技能 → 添加技能 → 上传技能」导入同一个 ZIP。完整使用说明见 [Skill](skills/tujie-math/SKILL.md) 与 [安装说明](skills/tujie-math/INSTALL.md)。

WorkBuddy 内置预览若限制音频地址，1.2.3 起的课件会在本地解码同一份内嵌录音。播放时无需联网。旧版课件可直接用浏览器打开。

## 教学范围与输出

- 上传试卷只用作教学资料：提取印刷题干和必要图表，不读取或批改学生在原卷上的作答，也不给成绩或错题诊断。
- 课程内新做的练习可以即时反馈。它们与上传试卷的作答分开。
- 分数课按运算结构分课，每课包含同类例题、六帧动画、两道练习和原题讲解；数量关系题包含分步图解与练习。
- 当前编译器支持分数四则与括号算式，以及八种内置数量关系。其他有唯一非负数值答案、至多四步四则运算且可用条形、部分或点图表达的题目，可由 Agent 编写 `kind: "plan"`；数值最多六位小数，除法必须精确。商和余数等复合答案、依赖尚未读清的图表、复杂几何与开放题超出当前格式时，应列出题号与原因，不能把部分课件说成全卷完成。
- 导出文件内嵌播放器与课程数据，可断网播放。分享前请检查题干没有姓名、学校或其他身份信息。

## 从源码构建和验证

```sh
npm test
python3 tools/tujie-math/package.py
python3 tools/tujie-math/package.py --redskill
npm pack --pack-destination dist
```

`scripts/` 和 `assets/` 是工具本体；`tools/tujie-math/package.py` 将它们同步到 `skills/tujie-math/`，并生成可独立安装的 Skill ZIP 和校验文件。`prepare-player.mjs` 仅供维护者从原项目更新公开播放器，普通使用无需原项目。

## 许可

本项目按 [MIT License](LICENSE) 发布。播放器内嵌的 React、Lucide React 和字体分别保留其原许可证，详见 [第三方许可声明](THIRD_PARTY_NOTICES.md)。
