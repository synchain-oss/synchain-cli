# Synchain CLI (`synchain`)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**English** · [简体中文](#简体中文)

> Upload a mix, post a note to your team and check the project calendar without leaving the terminal.

<p align="center"><img src="https://raw.githubusercontent.com/synchain-oss/synchain-cli/dev/docs/images/readme/cli-upload-post-en.png" alt="A terminal session: a dry run, an upload of mix.wav, a discussion post, and the post read back with the [AI] mark" width="820"></p>
<p align="center"><sub>Rehearse, upload a mix, post a note and read it back. Real CLI output against a local mock server; names and file are demo data.</sub></p>

Command-line interface for Synchain — the all-in-one music and audio production collaboration
platform. Uploading files and posting updates by hand in the browser takes time, and much of it is
work a script or an AI agent can do. With `synchain` you handle a project's **files**,
**calendar events** and **discussion** from the terminal, and you can read its **members** and
**notifications**.

[Website](https://www.synchain.ca/) · [Install](#install) · [Quick start on the website](https://www.synchain.ca/quickstart#install-cli) · [npm](https://www.npmjs.com/package/@synchain/cli) · [Releases](https://github.com/synchain-oss/synchain-cli/releases)

**Status:** released versions are on [npm](https://www.npmjs.com/package/@synchain/cli) and on
[Releases](https://github.com/synchain-oss/synchain-cli/releases). The
[changelog](https://github.com/synchain-oss/synchain-cli/blob/dev/CHANGELOG.md) on the `dev` branch
also lists changes that are not released yet.

## Why Synchain CLI

- **Send a bounce without opening the browser.** `synchain files upload ./mix.wav` puts the file
  in your project.
- **Rehearse first.** Every command that changes data takes `--dry-run`. It tells you what would
  change and leaves the project as it is.
- **Made for scripts and AI agents.** Output and errors can be JSON, and one call lists every
  command and option.
- **Posts from the CLI are marked.** A post written with a CLI key shows an AI badge in the web
  app and `[AI]` in the terminal.
- **Two locks on access.** A section opens to the CLI only when both your key and the project
  allow it. Files and Discussion are on by default. Calendar and Members are off until they are
  turned on.
- **Your key stays off the command line.** You paste it into a hidden prompt, or `login` reads it
  from an environment variable.

<p align="center"><img src="https://raw.githubusercontent.com/synchain-oss/synchain-cli/dev/docs/images/readme/discussion-ai-badge-en.webp" alt="A post in the web app's discussion area with the AI badge next to the author, showing the result of a stem check" width="632"></p>
<p align="center"><sub>A post with the AI badge in the web app's discussion area: a stem check that names the missing file. This is the web app's real interface, rendered on a local machine from the website code of December 2026. The post is demo data and did not go through the CLI. The author's name and avatar are covered.</sub></p>

## Install

```bash
npm install -g @synchain/cli        # global `synchain` binary
# or run without installing:
npx @synchain/cli --help
```

Requires Node.js ≥ 20.

## Quickstart

Generate a CLI key in the web app under
[**Settings → CLI Access**](https://www.synchain.ca/settings) (it is shown once, so copy it),
then:

```bash
npm install -g @synchain/cli
synchain login                       # paste the key at the hidden prompt
synchain whoami                      # check the key: prints you and your projects
synchain project ls                  # list projects
synchain project use <id>            # set the active project (an id, or the ref column of ls)
synchain files upload ./mix.wav      # upload a file to it
```

Without a terminal (CI, an AI agent), log in with the key in the environment instead —
`SYNCHAIN_TOKEN=synch_live_sk_… synchain login`, or in PowerShell
`$env:SYNCHAIN_TOKEN = "synch_live_sk_…"; synchain login` — and run the rest unchanged. In CI,
set `SYNCHAIN_TOKEN` from a secret rather than typing the key: a shell keeps what you type in its
history. `synchain --help` shows the same steps.

## Commands at a glance

| Group | Commands | Scope |
| --- | --- | --- |
| Auth | `login` · `logout` · `whoami` | — |
| Project | `project ls` · `project use <id>` | — |
| Files | `files ls` · `upload` · `download` · `mv` · `rename` · `rm` | `files` |
| Folders | `folders ls` · `mkdir` · `rename` · `rm` | `files` |
| Calendar | `calendar add` · `ls` · `edit` · `rm` | `calendar` |
| Discussion | `discussion ls` · `read` · `post` · `reply` | `discussion` |
| Members | `members ls` (read-only) | `members` |
| Notifications | `notifications ls` · `read` (alias `notif`) | — |
| Doctor | `doctor` (offline preflight) | — |
| Help | `help [topic]` | — |

Run `synchain help` or `synchain <group> --help` for options. Read commands accept `--json`.

The Scope column shows the access a command needs. Your key and the project must both allow it.
Files and Discussion access are on by default. Calendar and Members access are off until they are
turned on. You turn on your key's access under **Settings → CLI Access**; a project admin turns on
the project's under **Project Settings → Project CLI Access**. See [Scopes](./docs/reference.md#scopes).

## For scripts and AI agents

- **`--format json`** anywhere on the command line: turns on `--json` for every command that
  has it, and makes errors and `--help` JSON too.
- **`synchain --help --format json`** prints the whole command tree as JSON — every command,
  option and argument in one call.
- **`--dry-run`** on every command that changes data: resolves ids, validates the input,
  prints what would change, sends no write, exits `0`.
- **Non-interactive login**: with `SYNCHAIN_TOKEN` set, `synchain login` never prompts when
  stdin is not a terminal; without it, it exits `2` instead of waiting for input.
- **Structured errors**: when stderr is not a terminal, or JSON output was requested, an error
  is one JSON line on stderr — `{"error":{"code","status","url","detail"}}`.
  `SYNCHAIN_ERROR_FORMAT=text|json` overrides the terminal check: set `text` to keep the
  coloured messages when you redirect stderr to a log you read yourself (`2>err.log`).
- **Exit codes by category**: `0` ok, `1` other, `2` usage, `3` not authenticated,
  `4` forbidden, `5` not found, `6` conflict / validation, `7` rate limited, `8` server error.
- **`synchain doctor`**: an offline check of Node, config, key shape and base URL — no network
  request.
- **TypeScript types**: the package ships declarations and exports its error classes
  (`ApiError`, `AuthError`, `ForbiddenError`, `NotFoundError`, …).

Details: [docs/install-for-agents.md](./docs/install-for-agents.md).

## Documentation

- Full command reference: [docs/reference.md](./docs/reference.md)
- Agent / CI quickstart: [docs/install-for-agents.md](./docs/install-for-agents.md)

## Requirements & scope of this repo

**This repository is the CLI client only.** The Synchain platform (the server) is a
closed-source service hosted at `https://www.synchain.ca`. `https://www.synchain.cn` is the same
platform with the same accounts and keys. You need a Synchain account and a CLI key generated under
**Settings → CLI Access** to use this tool — you cannot self-host the server from this repo.

The key is stored in the OS config dir (`%APPDATA%\synchain` / `~/.config/synchain`,
mode `0600`) and is **never** accepted via an argv flag (use `SYNCHAIN_TOKEN` in CI, or
the interactive prompt). Discussion posts made through a CLI key are stamped
`is_ai_generated=true`: the web UI shows them with an **AI** badge, and the terminal marks them
`[AI]`.

## License

[MIT](./LICENSE) © 2026 Synchain

## More from Synchain

The platform runs in the browser: [www.synchain.ca](https://www.synchain.ca/). Related open-source
projects:

- [Synchain Bridge](https://github.com/synchain-oss/synchain-bridge): a plugin that sends your
  DAW's sound to a Synchain room.
- [All projects of synchain-oss](https://github.com/synchain-oss)

---

## 简体中文

# Synchain CLI (`synchain`)

> 不用离开终端,就能上传混音、给团队发一条讨论、查看项目日历。

<p align="center"><img src="https://raw.githubusercontent.com/synchain-oss/synchain-cli/dev/docs/images/readme/cli-upload-post-zh.png" alt="一段终端操作:先演练,再上传 mix.wav,发一条讨论,然后把这条带 [AI] 标记的讨论读回来" width="820"></p>
<p align="center"><sub>先演练,再上传混音、发一条讨论并读回来。画面是命令行的真实输出,服务器是本机模拟的,名字和文件是演示数据。命令行只有英文界面。</sub></p>

Synchain 的命令行工具。Synchain 是一站式音乐与音频制作协作平台。上传文件、发进度这类事,在浏览器里一件件手动做很花时间,其中不少可以交给脚本或 AI agent。用 `synchain`,你可以在终端里处理项目的**文件**、**日历事件**和**讨论**,查看**成员**和**通知**。

[官网](https://www.synchain.cn/zh) · [安装](#安装) · [官网上的快速上手](https://www.synchain.cn/zh/quickstart#install-cli) · [npm](https://www.npmjs.com/package/@synchain/cli) · [Releases](https://github.com/synchain-oss/synchain-cli/releases)

**状态:** 已发布的版本在 [npm](https://www.npmjs.com/package/@synchain/cli) 和 [Releases](https://github.com/synchain-oss/synchain-cli/releases) 上。`dev` 分支的 [CHANGELOG](https://github.com/synchain-oss/synchain-cli/blob/dev/CHANGELOG.md) 里还列出了没有发布的改动。

## 为什么用 Synchain CLI

- **不开浏览器就能交混音。** 运行 `synchain files upload ./mix.wav`,文件就进了项目。
- **先演练,再执行。** 所有会改动数据的命令都支持 `--dry-run`。它告诉你会改什么,项目里的数据保持原样。
- **为脚本和 AI agent 准备。** 输出和错误都可以是 JSON,一条命令就能列出全部命令和选项。
- **命令行发的帖子有标记。** 用 CLI key 发的帖子,网页上带「AI」徽章,终端里显示 `[AI]`。
- **权限有两道锁。** key 和项目两边都允许,命令行才能访问对应的板块。文件和讨论默认开启。日历和成员默认关闭,要先打开才能用。
- **key 不出现在命令行里。** 在隐藏的输入提示里粘贴,或者让 `login` 从环境变量读取。

<p align="center"><img src="https://raw.githubusercontent.com/synchain-oss/synchain-cli/dev/docs/images/readme/discussion-ai-badge-zh.webp" alt="网页讨论区里的一条帖子,发帖人旁边有「AI」徽章,内容是分轨核对的结果" width="632"></p>
<p align="center"><sub>网页讨论区里一条带「AI」徽章的帖子:核对分轨,指出缺了哪一条。画面是网页应用的真实界面,用 2026 年 12 月的网站代码在本机渲染。帖子是演示数据,没有经过命令行。发帖人的名字和头像已遮住。</sub></p>

## 安装

```bash
npm install -g @synchain/cli    # 或 npx @synchain/cli --help
```

需要 Node.js ≥ 20。

## 快速上手

在网页应用的 [**账号设置 → CLI 访问**](https://www.synchain.cn/settings) 里生成 CLI key(只显示一次,请当场复制),然后:

```bash
npm install -g @synchain/cli
synchain login                       # 在隐藏输入提示里粘贴 key
synchain whoami                      # 验证 key:打印你的账号与项目
synchain project ls                  # 列出项目
synchain project use <id>            # 设为当前项目(id,或 ls 输出的 ref 列)
synchain files upload ./mix.wav      # 上传文件到该项目
```

没有终端时(CI、AI agent),改用环境变量登录:`SYNCHAIN_TOKEN=synch_live_sk_… synchain login`,PowerShell 里写作 `$env:SYNCHAIN_TOKEN = "synch_live_sk_…"; synchain login`,其余步骤不变。CI 里请从 secret 注入 `SYNCHAIN_TOKEN`,不要在 shell 里手敲 key:shell 会把敲过的内容留在历史记录里。`synchain --help` 也会列出这些步骤。

## 命令总览

| 分组 | 命令 | scope |
| --- | --- | --- |
| 鉴权 | `login` · `logout` · `whoami` | — |
| 项目 | `project ls` · `project use <id>` | — |
| 文件 | `files ls` · `upload` · `download` · `mv` · `rename` · `rm` | `files` |
| 文件夹 | `folders ls` · `mkdir` · `rename` · `rm` | `files` |
| 日历 | `calendar add` · `ls` · `edit` · `rm` | `calendar` |
| 讨论 | `discussion ls` · `read` · `post` · `reply` | `discussion` |
| 成员 | `members ls`(只读) | `members` |
| 通知 | `notifications ls` · `read`(别名 `notif`) | — |
| 自检 | `doctor`(离线预检) | — |
| 帮助 | `help [topic]` | — |

各命令的选项见 `synchain help` 或 `synchain <分组> --help`。读取类命令支持 `--json`。

scope 一栏是命令需要的权限,key 和项目两边都要允许。文件和讨论的权限默认开启。日历和成员的权限默认关闭,要先打开才能用。key 的权限由你在 **账号设置 → CLI 访问** 里打开,项目的权限由项目管理员在 **项目设置 → 项目级 CLI 访问** 里打开。详见 [Scopes](./docs/reference.md#scopes)。

## 面向脚本与 AI agent

- **`--format json`**:可放在命令行任意位置;对所有带 `--json` 的命令等同打开 `--json`,错误与 `--help` 也随之输出 JSON。
- **`synchain --help --format json`**:把整棵命令树输出为 JSON —— 一次调用拿到全部命令、选项与参数。
- **`--dry-run`**:所有会改动数据的命令都支持;解析 id、校验输入、打印将要做的改动,不发送任何写请求,退出码 `0`。
- **非交互登录**:stdin 不是终端时,设置了 `SYNCHAIN_TOKEN` 的 `synchain login` 不会弹任何提示;没设置则以退出码 `2` 结束,而不是等待输入。
- **结构化错误**:stderr 不是终端、或要求了 JSON 输出时,错误是 stderr 上的一行 JSON —— `{"error":{"code","status","url","detail"}}`;`SYNCHAIN_ERROR_FORMAT=text|json` 可覆盖终端判断:把 stderr 重定向到自己要看的日志(`2>err.log`)时,设为 `text` 可保留原来的彩色文字。
- **按类别区分的退出码**:`0` 成功、`1` 其它、`2` 用法错误、`3` 未认证、`4` 无权限、`5` 不存在、`6` 冲突 / 校验失败、`7` 限流、`8` 服务端错误。
- **`synchain doctor`**:离线检查 Node、配置、key 形态与 base URL,不发任何网络请求。
- **TypeScript 类型**:包内附带类型声明,并导出错误类(`ApiError`、`AuthError`、`ForbiddenError`、`NotFoundError` 等)。

详见 [docs/install-for-agents.md](./docs/install-for-agents.md)。

## 文档

[docs/reference.md](./docs/reference.md) · [docs/install-for-agents.md](./docs/install-for-agents.md)

## 需求与本仓库范围

本仓库只是 CLI 客户端;服务端是 `https://www.synchain.ca` 上的闭源平台,`https://www.synchain.cn` 是同一个平台,账号和 key 通用(需账号 + **账号设置 → CLI 访问** 生成的 key,无法用本仓库自建)。key 存于 `%APPDATA%\synchain` / `~/.config/synchain`(mode `0600`),绝不走 argv;CLI key 发布的帖标记 `is_ai_generated=true`,网页上显示「AI」徽章,终端里显示 `[AI]`。

## 许可证

[MIT](./LICENSE) © 2026 Synchain

## Synchain 的其他项目

平台在浏览器里运行:[www.synchain.cn](https://www.synchain.cn/zh)。相关的开源项目:

- [Synchain Bridge](https://github.com/synchain-oss/synchain-bridge):把 DAW 里的声音送进 Synchain 房间的插件。
- [synchain-oss 的全部项目](https://github.com/synchain-oss)
