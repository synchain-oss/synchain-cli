# Maintainer notes

几条只对本仓维护者有意义的口径。外部贡献者不必读这一篇 —— 你需要的都在
[CONTRIBUTING.md](../CONTRIBUTING.md) 与 [CLAUDE.md](../CLAUDE.md) 里。

## 发版

完整手册见 [RELEASING.md](./RELEASING.md):`dev` → `prod`(PR,merge commit)→ 在 `prod` 的合并提交上打 tag →
`npm publish`(`prepublishOnly` 守卫)→ GitHub Release → purge jsDelivr → 五处回读;另含预发布、回滚、补建 Release
与历史缺口。`docs/reference.md` 的「Publishing (maintainers)」一节是冻结契约的一部分,只写了最简命令,以 RELEASING.md 为准。

## 内部规划编号

本仓的 workflow 注释、配置文件与变更文档里曾散布一批形如 `J20` / `C10` / `ADR-013` /
`12 §2.1` 的编号。它们指向维护者的内部规划文档 —— 不在本仓库内,外部读者无从追溯,
所以已经从公开文本里清掉:对外部读者承重的那几处改写成了自含说明(理由直接写出来),
纯索引的删掉。

需要溯源时参见内部规划文档。写新注释时请把理由本身写出来,不要只留编号 ——
一条读者打不开的引用等于没写理由,而它读起来像写了。

同类的还有 commit message:本仓早期的 commit message 里也有这类编号与内部文档路径。
历史不改,但后续提交不再带。

## runner 版本

本仓自己的 job 用滚动标签 `ubuntu-latest`(`ci` 的 Windows 格用 `windows-latest`),不钉具体镜像版本(如 `ubuntu-24.04`)。
调用 `Synchain-oss/ci-workflows` 的四个 review bot 不写 `runs-on`,runner 由中央 workflow 决定
(`claude-review` 用 `ubuntu-slim`,`pr-agent`、`pr-agent-claude` 与 `deepseek-review` 用 `ubuntu-latest`)。

理由:本仓的 job 只有 Node 构建/测试与 shell 断言,没有对镜像版本敏感的步骤 —— 钉版本
买不到可复现性上的多少东西,却要跟着 runner image 的弃用节奏定期手工升级,单人维护下
这份成本大于收益。滚动更新至今没有咬过本仓。

这条是当前口径,不是定论;真要改钉版本,先参见内部规划文档。需要复现某次跑的环境时,
run 日志顶部记着当次的镜像版本。

## 与其他仓库保持一致的两处

下面两处在维护者的其他仓库里有对应副本,改动需要同步过去(不同步不会有任何东西变红,
所以只能靠这条记着):

- `CLAUDE.md` §0 安全铁律。**第 1-3 条是通用禁令,逐字同步**;第 4、5 条为了让外部读者
  读得懂,已经改成自含说明,里面带了本仓专有的锚点(`review-dispatch.yml`、
  `claude-review.yml` 的 `extra_prompt` 末尾),那两条只要求**语义一致**,锚点各仓按自己的文件名写。
- `.github/workflows/branch-gate.yml` 的 `branch-gate` job。

**待同步(同步完请删掉本段)**:清理内部编号的那次改写动了 `CLAUDE.md` §0 第 4、5 条与
`branch-gate.yml` 的几条注释,还没有同步到其他副本。

## `scripts/check-readme-parity.ps1` 的双文件模式

本仓 README 是单文件双语,只用 `-SingleFile` 模式;脚本里的双文件模式(`-A` / `-B`)
在本仓是死代码。保留而不删,是为了与维护者其他项目共用的同一份脚本保持一致;
要删改这一半,先参见内部规划文档。

## 公开仓库设置

见 [PUBLIC_LAUNCH_SETTINGS.md](./PUBLIC_LAUNCH_SETTINGS.md)。

## 临时测试

这一行只用于验证 review 检查,不会合入。
再推一次,验证评论原地更新。
