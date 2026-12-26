# 变更文档:列表端点的可选查询参数 `idPrefix`(2026-12-25)

> 状态:**等待维护者批准**(合并本 PR 即视为批准)。
> 性质:**additive,零 breaking** —— 四个已有的列表 GET 多接受一个可选参数;没有新端点,没有字段或
> scope 语义变化。新 CLI ↔ 老服务端、老 CLI ↔ 新服务端两个方向都兼容。

## 背景

CLI 接受 8 位短 id。此前服务端不提供按前缀查找,CLI 只能把整个列表拉下来自己匹配:全项目的文件、
前后各一年的日程、全部讨论帖。项目越大越慢;一年以外的日程还会查不到。

## 契约

适用于 `GET /api/projects/<id>/` 下的 `files`、`folders`、`schedule`、`discussion`。

| 项 | 约定 |
| --- | --- |
| 参数 | `idPrefix`,可选。uuid 的前 8 到 36 个字符,连字符在 uuid 的位置上,大小写不限 |
| 命中范围 | 整个项目;`all`、`folderId`、`startDate`、`endDate`、`limit`、`offset` 在带 `idPrefix` 时不起作用 |
| 响应 | 外形与该端点的完整列表相同,只含匹配的记录,按 id 升序,最多 10 条;没有匹配是 `200` + 空列表 |
| 错误 | 格式不对:`400 {"error":"invalid_id_prefix"}`。未登录、非成员、缺 scope 的答复与不带参数时相同,且先于格式检查 |
| 不带参数 | 与此前完全一致 |

## CLI 侧

- 解析 id 时把 `idPrefix` 和原来的参数**一起**发(例如 `files?all=1&idPrefix=3f9a1c2b`),拿到的结果
  仍在本地匹配一遍。老服务端忽略不认识的参数、返回完整列表,结果与此前相同。
- 输入不是合法的 uuid 前缀,或者不足 8 位,就不发这个参数,走原来的完整列表。
- `id_not_found`、`ambiguous_id` 的错误码、退出码与文案不变。歧义文案里的匹配数最多显示到 10。
- `discussion read` 要打印整条线程,仍取全部帖子。

## 冻结面

`docs/reference.md`、`src/constants.ts` **未触碰**:命令、参数、输出、错误码、scope 都没有变化,
reference 里关于前缀的说明仍然成立。

**contract-impact: additive(一个可选的请求参数)。**
