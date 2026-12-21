# 图解数学课程生成器

把已核对的小学数学题目计划编译成单文件、可离线打开的 HTML 课程。课程沿用“图解数学”的动画讲解播放器，支持分数混合运算和小学数量关系题。

**[小学版在线体验](https://primary-math.clyna.ai/)**：可查看图解数学的小学题动画讲解示例。这里的开源工具生成本地 HTML；网页不是本工具的试卷上传入口。

## 两种用法

### 命令行工具

需要 Node.js 22.13 或更新版本。工具无运行时依赖，也不需要模型 API Key、数据库或网络服务。

克隆仓库即可运行自带的虚构示例：

```sh
git clone https://github.com/is-spectator/tujie-math.git
cd tujie-math
npm install -g .
tujie-math --input examples/fraction-course-plan.json --check
tujie-math --input examples/fraction-course-plan.json --out lesson.html
```

`examples/eight-fraction-worksheet-plan.json` 是一份仅含印刷算式的八题计划，按六种运算结构编成课程；Skill ZIP 的 `references/` 也带有这份样例。可运行 `tujie-math --input examples/eight-fraction-worksheet-plan.json --check` 核对八题，再用 `--out eight-lessons.html` 导出并离线打开。

也可以从 [Releases](https://github.com/is-spectator/tujie-math/releases) 下载 `tujie-math-1.1.0.tgz`，用 `npm install -g ./tujie-math-1.1.0.tgz` 安装，然后用自己的教学计划 JSON 调用命令。源码仓库内还可直接运行 `node scripts/lesson.mjs`。`--input -` 从标准输入读取 JSON。`--check` 返回 JSON 校验报告；`--out` 生成新的 `.html` 文件，工具不会覆盖已有课件。报告有待核对题时退出码为 2，此时导出的 HTML 可能只包含已核对的部分题目。

命令行工具接收**教学计划 JSON**，不会直接识别图片或 PDF。[分数计划格式](skills/tujie-math/references/fractions.md)和[数量关系计划格式](skills/tujie-math/references/plan-format.md)列出了字段和示例。

### Codex / WorkBuddy Skill

Skill 让支持视觉的 Agent 读取用户上传的试卷图片或 PDF，核对印刷题干，编写教学计划，再调用同一编译器导出课程。扫描不清的题会列为待核对，不应猜测。

从 [Releases](https://github.com/is-spectator/tujie-math/releases) 下载 `tujie-math-skill.zip` 和 `tujie-math-skill.sha256`。Codex 安装方法：

```sh
shasum -a 256 -c tujie-math-skill.sha256
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
unzip tujie-math-skill.zip -d "${CODEX_HOME:-$HOME/.codex}/skills"
```

重启或重新加载 Skills 后，上传试卷并说：“用 `$tujie-math` 把这份试卷做成离线图解课程，不批改卷上作答。”WorkBuddy 桌面版可在「专家·技能·连接器 → 技能 → 添加技能 → 上传技能」导入同一个 ZIP。完整使用说明见 [Skill](skills/tujie-math/SKILL.md) 与 [安装说明](skills/tujie-math/INSTALL.md)。

## 教学范围与输出

- 上传试卷只用作教学资料：提取印刷题干和必要图表，不读取或批改学生在原卷上的作答，也不给成绩或错题诊断。
- 课程内新做的练习可以即时反馈。它们与上传试卷的作答分开。
- 分数课按运算结构分课，每课包含同类例题、六帧动画、两道练习和原题讲解；数量关系题包含分步图解与练习。
- 当前编译器支持分数四则与括号算式，以及八种内置数量关系。其他有唯一非负数值答案、至多三步四则运算且可用条形、部分或点图表达的题目，可由 Agent 编写 `kind: "plan"`；数值最多两位小数，除法必须精确。商和余数等复合答案、依赖尚未读清的图表、复杂几何与开放题超出当前格式时，应列出题号与原因，不能把部分课件说成全卷完成。
- 导出文件内嵌播放器与课程数据，可断网播放。分享前请检查题干没有姓名、学校或其他身份信息。

## 从源码构建和验证

```sh
npm test
python3 tools/tujie-math/package.py
npm pack --pack-destination dist
```

`scripts/` 和 `assets/` 是工具本体；`tools/tujie-math/package.py` 将它们同步到 `skills/tujie-math/`，并生成可独立安装的 Skill ZIP 和校验文件。`prepare-player.mjs` 仅供维护者从原项目更新公开播放器，普通使用无需原项目。

## 许可

本项目按 [MIT License](LICENSE) 发布。播放器内嵌的 React、Lucide React 和字体分别保留其原许可证，详见 [第三方许可声明](THIRD_PARTY_NOTICES.md)。
