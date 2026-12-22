# CLAUDE.md — Synchain CLI 工作规范

本文件是本仓库内 AI 编码代理的工作规范;与用户口头/书面指令冲突时以用户为准。

## 0. 基本约定

- 沟通语言:中文。面向外部贡献者的 issue/PR 回复,用对方使用的语言。
- Git 提交身份:`DLsnows`。
- 技术栈:Node.js ≥ 20、TypeScript(ESM)、commander、vitest。
- 维护者口径(runner 版本、内部规划编号的处理)见 [docs/MAINTAINERS.md](./docs/MAINTAINERS.md)。

### §0 安全铁律

1. 任何 key/token 绝不明文入库,包括测试用的假 key(secret scanning push protection 会直接拒推)。
2. workflow 里引用 secret 只能用 ${{ secrets.X }};禁止 echo 到日志、禁止写进 artifact。
3. 新增第三方 action 必须 pin 到 40 位 commit SHA(注释写版本号便于 dependabot 升级);
   @v2 / @main 这类可变 ref 一律不接受,org 白名单里的 owner/repo@* 通配不构成防护。
4. 【安全禁令】任何 workflow 一律不得使用 pull_request_target。
   这不是"不推荐"、不是"审计过就能用" —— 本项目不接受逐版本审计作为豁免理由。
   fork PR 的 AI 审查只走「维护者在 PR 上评论 /review 显式触发」(review-dispatch.yml),
   或 workflow_run 两阶段(全程不 checkout PR 代码);其余情况 fork PR 只跑无 secrets 的构建/测试。
   机器检查:零命中
   grep -rnE '^[[:space:]]*pull_request_target:|^[[:space:]]*on:.*pull_request_target|^[[:space:]]*-[[:space:]]*pull_request_target' .github/workflows
   (要断言的是「不得作为触发器」,而 `on:` 有四种合法写法,三支各管一段:块映射
   `pull_request_target:` 归第一支;行内标量 `on: pull_request_target` 与 flow 序列
   `on: [..., pull_request_target]` 归第二支;块序列的 `  - pull_request_target` 归第三支。
   三支都锚定行首:不锚定的话,解释这条规则的散文注释自己就是命中。已实测的连带命中只有
   两种 —— 写在 `on:` 那一行上的注释;以及行首直接以 `- ` 接这个词的行,现实中即
   `prompt: |` 块标量里那种 markdown 列表项。`#` 起头的注释行不命中(`#` 在 `-` 前面),
   `- run: …` 行尾提到这个词也不命中。两种连带都只出现在 `.github/workflows` 的 YAML 里,
   那种位置本来就该看一眼。)
5. 所有消费仓库外部文本的自动化(review bot、issue 分流、release notes 生成)的 prompt 末尾
   必须带「不可信数据声明」(固定结尾,现行文本见 claude-review.yml 的 `extra_prompt` 末尾);
   issue 分流 agent 额外受操作白名单约束。

## 1. 分支模型与工作流程

- dev 为默认主干。每个功能从最新的 `dev` 新开一条主支线 `feature/<name>`;几个功能可以同时各有一条,不设长期共用的主支线。
- 子支线 `feat/<slug>` 从所属的 `feature/<name>` 拉出,做完提 PR 合回同一条。§2 本地 gates 全过、评论全部处理完、review 干净后可以合入,
  AI agent 也可以合(仅限本仓分支的子 PR,fork PR 由维护者合)。
  不属于某条主支线的改动,`feat/<slug>` 可以直接从 `dev` 拉出、提 PR 到 `dev`。
- 合入 `dev`、`dev` → `prod`、打 tag、改仓库设置,只由维护者做。
- 合并子 PR 或合入 `dev` 时,squash 和 merge commit 的提交正文都要带 `Signed-off-by:`。GitHub 不会自动加,用 `gh pr merge` 时自己写进 `--body`;
  而主支线进 `dev`、`dev` 进 `prod` 时 DCO 逐个检查提交,merge commit 也不豁免。把 `dev` 同步进主支线用 `git merge --signoff origin/dev`,
  遇到冲突时用 `git commit -s` 收尾。
- prod = 最新已发布的版本(含 rc / beta),只收本仓 `dev` 的 PR(merge commit);发版 tag 只打在 prod 的合并提交上,
  npm 从该提交发布。不设 stage。流程见 [docs/RELEASING.md](./docs/RELEASING.md)。
- same-repo PR:仅接受 `feat/*` | `feature/*` 来源;另放行 `dependabot/*`。
- fork PR:免除 `feat/*` 命名规则,但 head 分支名不得为 `dev`/`stage`/`prod`/`feature/v1`/`feature/extraction`;只跑无 secrets 的构建/测试,review bot 不自动跑,维护者手工加 `source/external` label。
- branch-gate(required context)还承担 DCO(Signed-off-by)与冻结契约 path guard 两条断言。
- commit 规范:`type(scope): 描述`,描述可中可英;必须 `git commit -s`(DCO)。

## 2. 提 PR 前的本地 Gates

子 PR(base = `feature/<name>`)不触发完整 CI,本地必须跑:

```bash
npm ci
npm run typecheck
npm test -- --coverage        # vitest + 覆盖率阈值(见 §8)
npm run build
npm pack --dry-run
npm audit --audit-level=high
```

一键:`npm run gates`(package.json 里串起来)。合规扫描(gitleaks + reuse lint)见 §6,不进 `npm run gates` 字符串。

## 3. 评审规则

处理完所有 comment(不止 review bot 的),逐条回复/修改/标记 Resolve。`feature/*` 没有分支保护,子 PR 上还有未 Resolve 的 comment 时 GitHub 不会拦,合并前自己确认已全部 Resolve。

## 4. 各 Workflow 触发范围一览

| workflow | runner | 触发 | 说明 |
| --- | --- | --- | --- |
| `ci` | `ubuntu-latest` × node 20/22 + `windows-latest` × node 20 | PR → dev;push → dev、feature/** | jobs:checks / smoke / no-stale-refs / audit / compliance / secret-history / 聚合 cli-gate。fork PR 允许运行(无 secrets) |
| `branch-gate` | `ubuntu-latest` | PR → dev、prod | 分支命名(base = prod 只放行本仓 dev)+ DCO + 冻结契约 path guard;fork PR 免除命名但不得用保留长期分支名 |
| `claude-review` | 中央 workflow(`Synchain-oss/ci-workflows`),`ubuntu-slim` | same-repo PR(所有 base,晋升 PR dev → prod 除外) | 薄调用方:只放 `model` 与本仓 `focus` / `extra_prompt`;检查名 `claude-pr-review / review`;fork PR 不跑 |
| `deepseek-review` | 中央 workflow,`ubuntu-latest`(45 分钟) | **仅 `workflow_dispatch`** | Claude 额度用完时的手动备用;平时保持 disable,不会自动跑。用法:先 `gh workflow enable "DeepSeek PR Review"`,再 Actions → Run workflow → 填 PR 号,用完 `gh workflow disable "DeepSeek PR Review"`;检查名 `deepseek-pr-review / review` |
| `pr-agent` | 中央 workflow,`ubuntu-latest`(`docker run`) | same-repo PR → dev | 薄调用方:调用方只放 `provider` 与本仓专属的 `ignore_globs`,外加 `persistent_comments: false`(与 `pr-agent-claude` 两路都每次推送发新评论,互不覆盖)与 `review_labels: false`(不自动打标签);镜像按 digest 钉在中央,无备用模型;子 PR(base = feature/*)不跑;fork PR 不跑;检查名 `pr-agent / pr-agent` |
| `pr-agent-claude` | 中央 workflow,`ubuntu-latest`(`docker run`) | same-repo PR(所有 base,晋升 PR dev → prod 除外) | 维护者决定加的第二路 pr-agent,与 `pr-agent` 的 DeepSeek 交叉验证:`provider: anthropic`(Claude Haiku 5.5,`reasoning_effort: xhigh`),org 级 secret `CLAUDE_API_KEY_FOR_PR_REVIEW`,按量计费;薄调用方,调用方传 `provider`、`reasoning_effort`、`base_branches`、`secondary_on_bases`、`describe`、`review_labels`、`persistent_comments` 与 `ignore_globs`(`ignore_globs` 与 `pr-agent.yml` 保持一致);只评论,不改 PR 正文、不打标签、每次推送发新评论;子 PR(base = feature/*)也跑;fork PR 不跑;检查名 `pr-agent-claude / pr-agent`,不是必需检查 |
| `review-dispatch` | `ubuntu-latest` | `issue_comment`(`/review`,评论者 ∈ {OWNER,MEMBER,COLLABORATOR}) | fork PR 唯一 AI 审查通道 |

四个 review bot 文件都是调用 `Synchain-oss/ci-workflows` 的薄调用方,按 **commit SHA** 引用(行尾注释写版本;§0 第 3 条不放行 `@v1` 这类可变 ref),升级中央版本 = 四处一起改 SHA。除 `claude-review` 的模型由调用方的 `model` 指定(现为 Opus 5.6)外,模型、工具边界、符号链接拒审、diff 预取、draft / fork / dependabot 与晋升 PR 跳过、并发与超时都在中央;secret 由调用方逐个显式传入,只传该 workflow 用到的那一个(最小权限,不用 `secrets: inherit`)。`review-dispatch` 没有迁到中央(中央只接 `pull_request`),仍自带一份 prompt 与 `claude_args`;改 `claude-review.yml` 的 `focus` / `extra_prompt` 时要手动同步它。

成本纪律:runner 就低不就高;按量计费 bot 克制。

## 5. API 契约变更规范

CLI 与 Synchain 主应用之间没有代码级 import,只有一份运行时 HTTP API 契约。所有端点/字段/scope 语义以 `docs/reference.md`(公开命令参考)为准。改动端点/字段/scope 语义 = breaking change,必须:① 先获用户明确批准;② 同步 `docs/reference.md` 与 `src/constants.ts`(冻结面)与 `docs/install-for-agents.md`;③ 记 CHANGELOG。鉴权基础设施(CLI key 生成、Bearer 校验、scope 判定)位于闭源主仓,本仓不得假设其实现。

## 6. 环境与依赖

| 项 | 值 |
| --- | --- |
| 运行时 | Node ≥ 20、npm |
| 本地 gates | npm ci / typecheck / test --coverage / build / pack --dry-run / audit(§2) |
| 合规扫描 | 工作树:`gitleaks detect --no-git --redact --config .gitleaks.toml`;git 历史(HEAD 可达祖先):同命令去掉 `--no-git`(需完整 clone)。版本钉 .gitleaks-version。另 `pipx run reuse lint`。三条都不进 npm run gates 字符串 |
| CI secrets | CLAUDE_CODE_OAUTH_TOKEN、OPENCODE_GO_API_KEY_FOR_REVIEW、CLAUDE_API_KEY_FOR_PR_REVIEW(review bot;`OPENCODE_GO_API_KEY_FOR_REVIEW` 是仓库级 secret,2026-10-18 起由 `DEEPSEEK_KEY` 换成 OpenCode Go 网关 `https://opencode.ai/zen/go` 的 key;`CLAUDE_API_KEY_FOR_PR_REVIEW` 是 org 级 secret,Claude API 按量 key,只给 `pr-agent-claude` 用,直连 `api.anthropic.com`)。发布目前由维护者本地手工执行,不经 CI(仓内无 publish workflow);`npm publish` 先跑 `prepublishOnly`(`scripts/prepublish-check.mjs`),流程见 docs/RELEASING.md |
| 为什么强调本地 | 子 PR 不触发完整 CI;npm audit 与覆盖率阈值是 CI 硬门禁,本地先过 |

## 7. 安全铁律

1. 凭据 —— CLI key 形如 synch_live_sk_<48 hex>。
   · 绝不打印完整 key 到 stdout/stderr/日志/错误信息/调试输出,一律掩码(前 8 + 后 4)。
   · 绝不把 Authorization 头或完整响应体回显到错误信息里。
   · 配置文件在 POSIX 上创建后必须 chmod 0600;Windows 上写入用户 profile 目录。
   · 禁止把 key 作为命令行参数接收(会进 shell history 与进程列表);
     只接受环境变量(CI 免交互)或 prompts 的隐藏输入。
2. URL —— baseUrl 可被用户覆盖 ⇒ SSRF 面。
   scheme 白名单只允许 http/https;禁止 file:/javascript:/data:;
   拒绝带凭据的 URL(user:pass@);重定向不得跨 origin 自动跟随。
3. 路径 —— files upload/download 的本地路径必须做穿越校验:
   规范化后不得逃出用户指定的目标目录;拒绝绝对路径与 ..\ / ../ 组合;
   远端返回的文件名不得直接用于本地落盘(需消毒)。
4. 终端输出 —— 一切来自服务端的字符串(文件名、讨论内容、成员昵称)
   在打印前必须过 ANSI 转义消毒,防止终端转义注入。
5. 依赖 —— 新增运行时依赖必须在 PR 描述里论证必要性,且 npm audit --audit-level=high 通过。

## 8. 测试规则

每新增或修改一个子命令 / 一个网络调用 / 一处用户输入解析,必须同时补齐对应的测试:

| 改动类型 | 必补测试(沿用现有文件的模式) |
| --- | --- |
| 新命令 / 改参数解析 | src/__tests__/commander.test.ts |
| 任何网络调用 | api.test.ts(鉴权头、错误码、超时) |
| 任何打印服务端字符串 | sanitize.test.ts(ANSI 注入用例) |
| 任何接受 URL / baseUrl | url.test.ts(scheme 白名单 + 拒绝用例) |
| 任何接受本地路径 | files.test.ts(路径穿越用例) |
| 任何接受 id / 前缀 | resolve-id.test.ts(歧义前缀、空匹配) |
| 任何读写配置 | config.test.ts(权限、掩码、缺省) |

覆盖率门槛(vitest,仿主仓"只卡纯逻辑"的思路):
· 纯逻辑安全模块(sanitize / url / resolve-id / config)≥ 90%
· src/ 整体 ≥ 80%
· 交互式 prompts 与 process.exit 路径排除在 include 之外
不达标 → CI 红,不得合并。

## 9. 标签

词表的唯一真源是 [.github/labels.json](./.github/labels.json),各标签的判据见[组织标签标准](https://github.com/synchain-oss/ci-workflows/blob/main/labels/README.md)。不要在 GitHub 上临时新建词表外的标签。

- agent 开 issue:恰好一个 `type/` 加一个 `prio/`,不打 `status/needs-triage`(它只由 issue 模板自动打)。
- 评审里留到以后做的意见,开 issue 时另加 `source/review`。
- PR 同样恰好一个 `type/` 加一个 `prio/`,有关联 issue 时沿用它的。
- `flag/frozen-contract` 只表示触及冻结契约(§5),不代表已批准,批准后也不摘;等维护者批准期间另加 `status/needs-decision`,批准后摘掉后者。
- `docs/contract-changes/` 里的旧文档仍写 `status/frozen-contract`,那是改名前的历史记录,不改。
