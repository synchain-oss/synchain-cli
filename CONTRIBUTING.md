# Contributing to Synchain CLI

感谢你的关注。本仓库是 Synchain CLI 的公开客户端,欢迎 issue 与 PR。以下是协作约定。

## 0. 语言政策

issue/PR 接受中文或英文;维护者内部沟通用中文。

## 1. 行为准则

参与本项目即视为同意 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。

## 2. 开发者原创声明(DCO)

每个 commit 必须带 `Signed-off-by:` 尾行 —— 用 `git commit -s`。本项目不采用 CLA(不需要额外基础设施,MIT 项目同样适用)。此条由 branch-gate 的 DCO step 机器强制;补救:`git commit -s --amend` 或 `git rebase --signoff`。

## 3. 分支模型

- 内部:每个功能从最新的 `dev` 新开一条主支线 `feature/<name>`,可以几条并行;子支线 `feat/<slug>` 从所属主支线拉出,提 PR 合回同一条。不属于某条主支线的改动,`feat/<slug>` 可以直接提 PR 到 `dev`。谁能合并、合并时怎么带 `Signed-off-by`,见 [CLAUDE.md](./CLAUDE.md) §1。
- 外部贡献者(仓库转为公开、Allow forking 打开后):fork → 任意分支名(请不要用 `dev`/`stage`/`prod`/`feature/v1`/`feature/extraction`)→ PR 到 `dev`。维护者会手工加 `source/external` label 并人工 review;自动化 review 只在维护者分支上运行,首次响应可能较慢。大改动请先开 issue 讨论。

## 4. Commit 规范

`type(scope): 描述`,type 取值:fix / feat / docs / chore / refactor / test / ci / style / perf / revert / harden。描述可中可英。

## 5. 环境搭建

运行 CLI 需要 Node.js ≥ 20;本地开发与测试(vitest 4 / vite 8)需要 Node.js ^20.19.0 或 ≥ 22.12.0,更早的 20.x / 22.x 上 `npm ci` 会报 EBADENGINE,测试可能跑不起来。`npm ci` 安装依赖,`npm run build` 产出 `dist/`,`npm link` 暴露全局 `synchain` 命令。

## 6. 提 PR 前的本地 gates

与 [CLAUDE.md](./CLAUDE.md) §2 同一份命令清单(单一真源):

```bash
npm ci
npm run typecheck
npm test -- --coverage
npm run build
npm pack --dry-run
npm audit --audit-level=high
```

一键 `npm run gates`。合规扫描(`gitleaks detect` + `pipx run reuse lint`)见 CLAUDE.md §6。

## 7. 评审流程与期望响应时间

维护者会逐条处理 PR 上的所有 comment(包括自动化 review)。首次响应一般在 3 个工作日内;小改动更快,大改动请先开 issue 对齐。

## 8. ★ 冻结契约:哪些 PR 一定不会被接受

- 不接受降低安全测试覆盖的 PR。
- 不接受把 CLI key 打印到 stdout / 日志 / 错误信息的 PR。
- 不接受绕过 URL scheme 白名单的 PR。

## 9. 发布流程(仅维护者)

见 [docs/RELEASING.md](./docs/RELEASING.md)(`docs/reference.md` 的「Publishing (maintainers)」一节只有最简命令);版本号在 `package.json`。

## 10. 仓库设置(仅维护者)

公开仓库应当保持的 GitHub 设置(分支保护、secret scanning、fork PR 审批等)见
[docs/PUBLIC_LAUNCH_SETTINGS.md](./docs/PUBLIC_LAUNCH_SETTINGS.md)。

## 11. 标签

词表见 [.github/labels.json](./.github/labels.json),各标签的判据见[组织标签标准](https://github.com/synchain-oss/ci-workflows/blob/main/labels/README.md)。

- 用 issue 模板提交时,类型和 `status/needs-triage` 会自动打上,优先级由维护者分拣时定,你不用管标签。
- 维护者和 AI agent 直接开 issue 时:恰好一个 `type/` 加一个 `prio/`,不打 `status/needs-triage`;评审里留到以后做的意见另加 `source/review`。
- `flag/frozen-contract` 只表示触及冻结契约,不代表已批准;等维护者批准期间另加 `status/needs-decision`。
