// SPDX-License-Identifier: MIT
import pc from "picocolors";
import { apiFetch, ApiError, reportError, resolveActiveProject, wantsJson } from "../api.js";
import { loadConfig } from "../config.js";
import { reportDryRun } from "../dry-run.js";
import { renderTable } from "../util/table.js";
import { idPrefixParam, isUuid, resolveByPrefix } from "../util/resolve-id.js";
import { sanitizeInline, sanitizeBlock, shortId, safeNumber } from "../util/sanitize.js";

// Discussion categories POST /discussion accepts (see docs/reference.md#discussion).
const CATEGORIES = ["mix", "master", "art", "release", "vocal", "general"] as const;
type Category = (typeof CATEGORIES)[number];

/** Flat post as served by GET /discussion (camelCase, with the author's name). */
export interface DiscussionPost {
  id: string;
  projectId: string;
  userId: string;
  parentId: string | null;
  title: string;
  content: string;
  category: string | null;
  pinned: boolean;
  threadState: string;
  isEdited: boolean;
  isAiGenerated: boolean;
  createdAt: string;
  updatedAt: string;
  authorName: string;
}

interface DiscussionListResponse {
  posts: DiscussionPost[];
}

/** A root thread in a paginated `discussion ls` page (server stamps replyCount). */
export interface PagedDiscussionPost extends DiscussionPost {
  replyCount: number;
}

/** Paginated GET /discussion response (returned when ?limit / ?offset is sent). */
interface DiscussionPageResponse {
  posts: PagedDiscussionPost[];
  total: number;
  limit: number;
  offset: number;
}

/** The POST /discussion response is the raw inserted row (snake_case). */
interface CreatedRow {
  id: string;
}

export interface DiscussionFlags {
  title?: string;
  content?: string;
  category?: string;
  project?: string;
  json?: boolean;
  limit?: string;
  offset?: string;
  dryRun?: boolean;
}

/**
 * How much of the body a dry run echoes back. The rehearsal answers "was my body read" (a piped
 * `--content -` in particular), not "print it again": a count plus the opening is enough.
 */
const DRY_RUN_CONTENT_PREVIEW_CHARS = 120;

/**
 * Cuts on code points, not UTF-16 units: `slice` on the string could split an emoji's surrogate
 * pair and leave a lone half at the end of the preview (`\ud83d` in JSON, a replacement glyph on
 * a terminal).
 */
function contentPreview(content: string): string {
  const codePoints = Array.from(content);
  return codePoints.length <= DRY_RUN_CONTENT_PREVIEW_CHARS
    ? content
    : `${codePoints.slice(0, DRY_RUN_CONTENT_PREVIEW_CHARS).join("")}…`;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return ""; // nothing piped — don't hang.
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** Every post; with `idInput`, only those it may refer to if the server can (see idPrefixParam). */
async function fetchPosts(projectId: string, idInput = ""): Promise<DiscussionPost[]> {
  const qs = new URLSearchParams(idPrefixParam(idInput)).toString();
  const res = await apiFetch<DiscussionListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/discussion${qs ? `?${qs}` : ""}`
  );
  return res.posts;
}

/**
 * Builds the `?limit&offset` query for `discussion ls`. Always includes `limit`
 * (default 50) so the server uses its paginated mode; `offset` defaults to 0.
 * commander passes flag values as strings — the server does the numeric parsing
 * and clamps (limit ∈ [1,100], offset ≥ 0), so we forward them verbatim.
 * Exported for tests.
 */
export function buildListQuery(flags: DiscussionFlags): string {
  const qs = new URLSearchParams();
  qs.set("limit", flags.limit ?? "50");
  qs.set("offset", flags.offset ?? "0");
  return qs.toString();
}

/** Fetch one page of root threads (with server-side reply counts) for `discussion ls`. */
async function fetchPage(
  projectId: string,
  flags: DiscussionFlags
): Promise<DiscussionPageResponse> {
  return apiFetch<DiscussionPageResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/discussion?${buildListQuery(flags)}`
  );
}

/** Builds a thread tree from a flat post list and renders it. Exported for tests. */
export function renderThread(root: DiscussionPost, all: DiscussionPost[]): string {
  const byParent = new Map<string, DiscussionPost[]>();
  for (const p of all) {
    if (!p.parentId) continue;
    const arr = byParent.get(p.parentId) ?? [];
    arr.push(p);
    byParent.set(p.parentId, arr);
  }
  for (const arr of byParent.values()) arr.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const aiTag = (p: DiscussionPost) => (p.isAiGenerated ? " [AI]" : "");
  const lines: string[] = [];
  // 消毒服务端字段：单行头用 sanitizeInline（防注入换行伪造连接线/缩进），正文用
  // sanitizeBlock（保留多行结构、去 ANSI/CR/控制字符）。aiTag/connector/indent 是 CLI 生成、安全。
  lines.push(
    `${sanitizeInline(root.title)}${aiTag(root)} — by ${sanitizeInline(root.authorName)} @ ${sanitizeInline(root.createdAt)}`
  );
  lines.push("-----");
  lines.push(sanitizeBlock(root.content));
  lines.push("-----");

  // Replies nest to any depth. `visited` guards against a `parentId` cycle in malformed data,
  // which would otherwise recurse forever — the API imposes no depth limit, so the client
  // cannot assume the tree is shallow or acyclic.
  const visited = new Set<string>();
  function walk(parent: DiscussionPost, depth: number): void {
    if (visited.has(parent.id)) return;
    visited.add(parent.id);
    const children = byParent.get(parent.id) ?? [];
    const indent = "    ".repeat(depth);
    children.forEach((child, idx) => {
      const isLast = idx === children.length - 1;
      const connector = isLast ? "└──" : "├──";
      lines.push(
        `${indent}${connector} ${shortId(child.id)} by ${sanitizeInline(child.authorName)}${aiTag(child)} @ ${sanitizeInline(child.createdAt)}`
      );
      const contentIndent = `${indent}    `;
      for (const contentLine of sanitizeBlock(child.content).split("\n"))
        lines.push(`${contentIndent}${contentLine}`);
      walk(child, depth + 1);
    });
  }
  walk(root, 0);
  return lines.join("\n");
}

/**
 * Table rows for a paginated `discussion ls` page. Uses the server-supplied
 * `replyCount` directly — no client-side tree walk (a page holds only root
 * threads, not their replies). Exported for tests.
 */
export function threadTableRows(posts: PagedDiscussionPost[]): Array<Record<string, unknown>> {
  return posts.map((t) => ({
    id: shortId(t.id),
    title: t.title,
    author: t.authorName,
    category: t.category ?? "",
    state: t.threadState,
    ai: t.isAiGenerated ? "[AI]" : "",
    replies: t.replyCount,
    updated: t.updatedAt,
  }));
}

/**
 * Footer for a paginated `discussion ls` page — a "showing X–Y of N" line, plus
 * a `--offset` hint when a next page exists. Returns null when a single page
 * covers everything (offset 0 and the page holds every thread). Exported for tests.
 */
export function paginationFooter(
  offset: number,
  count: number,
  total: number,
  limit: number
): string | null {
  // These are declared `number`, but that is a compile-time claim: `apiFetch` is a bare
  // `res.json() as T`, so `total` can arrive as a string carrying an escape sequence. Validate
  // **before** the arithmetic -- `offset + 1` on a string is concatenation, so a check applied
  // to the result would already be too late.
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!finite(offset) || !finite(count) || !finite(total)) {
    // Nothing meaningful to compute from a malformed page; show what arrived, sanitized,
    // rather than printing arithmetic performed on it.
    return `Showing ${safeNumber(count)} of ${safeNumber(total)} threads (pagination unavailable: malformed response)`;
  }
  const hasNext = offset + count < total;
  if (offset === 0 && !hasNext) return null;
  const line = `Showing ${offset + 1}–${offset + count} of ${total} threads`;
  // `limit` is checked separately because it feeds only the next-page hint. Folding it into the
  // guard above would let a server that mangles just `limit` degrade an otherwise perfectly
  // computable `Showing X–Y of N` into "malformed response" -- and on a single-page result,
  // where this function returns null today, it would conjure a line out of nothing.
  if (!hasNext) return line;
  // The healthy half of this hint exists to be copied verbatim, so the degraded half must not
  // keep the `--offset ` prefix: `--offset unavailable` reads as a runnable command and is not
  // one -- commander rejects it. Say that more exists without offering a flag that cannot work.
  return finite(limit)
    ? `${line} · next page: --offset ${offset + limit}`
    : `${line} · more results exist (page size unavailable; pass --offset yourself)`;
}

export async function runDiscussionLs(flags: DiscussionFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    const projectId = resolveActiveProject(cfg, flags.project);
    const res = await fetchPage(projectId, flags);
    if (wantsJson(flags)) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    if (res.posts.length === 0) {
      // Distinguish "paged past the end" from a genuinely empty project so an
      // `--offset` overrun doesn't read as "(no discussion threads)".
      if (res.offset > 0 && res.total > 0) {
        console.log(
          pc.dim(
            `(no threads at offset ${safeNumber(res.offset)} — ${safeNumber(res.total)} total; use a smaller --offset)`
          )
        );
      } else {
        console.log(pc.dim("(no discussion threads)"));
      }
      return;
    }
    console.log(
      renderTable(
        [
          { header: "id", key: "id" },
          { header: "title", key: "title" },
          { header: "author", key: "author" },
          { header: "category", key: "category" },
          { header: "state", key: "state" },
          { header: "ai", key: "ai" },
          { header: "replies", key: "replies" },
          { header: "updated", key: "updated" },
        ],
        threadTableRows(res.posts)
      )
    );
    // 页脚：仅当有上一页（offset>0）或有下一页时显示（单页覆盖全部则省略）。
    const footer = paginationFooter(res.offset, res.posts.length, res.total, res.limit);
    if (footer) console.log(pc.dim(footer));
  } catch (err) {
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

export async function runDiscussionRead(postId: string, flags: DiscussionFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    const projectId = resolveActiveProject(cfg, flags.project);
    // Every post, not a lookup by prefix: the whole thread around the match is printed below.
    const posts = await fetchPosts(projectId);
    // Resolve exactly like `discussion reply` (exact id → unique prefix → error on
    // zero/ambiguous). A previous `find(startsWith)` silently picked the first hit,
    // so a shared prefix could `read` a different thread than `reply` targets.
    const root = await resolveByPrefix(postId, async () => posts, "post");
    // If the user passed a reply id, walk up to its root for thread context.
    let effectiveRoot = root;
    const byId = new Map(posts.map((p) => [p.id, p] as const));
    const seen = new Set<string>();
    while (effectiveRoot.parentId && !seen.has(effectiveRoot.id)) {
      seen.add(effectiveRoot.id);
      const parent = byId.get(effectiveRoot.parentId);
      if (!parent) break;
      effectiveRoot = parent;
    }

    if (wantsJson(flags)) {
      const wanted = new Set<string>([effectiveRoot.id]);
      let frontier = [effectiveRoot.id];
      while (frontier.length > 0) {
        const next: string[] = [];
        for (const p of posts) {
          if (p.parentId && frontier.includes(p.parentId) && !wanted.has(p.id)) {
            wanted.add(p.id);
            next.push(p.id);
          }
        }
        frontier = next;
      }
      console.log(
        JSON.stringify(
          posts.filter((p) => wanted.has(p.id)),
          null,
          2
        )
      );
      return;
    }

    console.log(renderThread(effectiveRoot, posts));
  } catch (err) {
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

async function resolveContent(flagContent: string | undefined): Promise<string> {
  if (flagContent === undefined) {
    throw new Error("--content is required (use '-' to read from stdin).");
  }
  if (flagContent === "-") {
    const piped = (await readStdin()).trim();
    if (!piped) throw new Error("--content '-' was given but stdin was empty.");
    return piped;
  }
  return flagContent;
}

function validateCategory(c: string | undefined): Category {
  if (!c) return "general";
  if ((CATEGORIES as readonly string[]).includes(c)) return c as Category;
  throw new Error(`Invalid --category "${c}". Must be one of: ${CATEGORIES.join(", ")}.`);
}

const AI_NOTE =
  "Note: writes via a CLI key are flagged is_ai_generated=true and display an [AI] badge in the web UI.";

export async function runDiscussionPost(flags: DiscussionFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    if (!flags.title || !flags.title.trim()) {
      reportError(new Error("--title is required and must be non-empty."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }
    const projectId = resolveActiveProject(cfg, flags.project);
    const category = validateCategory(flags.category);
    const content = (await resolveContent(flags.content)).trim();
    if (!content) {
      reportError(new Error("--content must be non-empty."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }

    // After `--content -` has been read: confirming the piped body arrived (and how long it is)
    // is what this rehearsal is for. Reading stdin is local; nothing remote changes.
    if (flags.dryRun) {
      const title = flags.title!.trim();
      reportDryRun(flags, {
        action: "discussion.post",
        target: {
          project: projectId,
          title,
          category,
          contentChars: content.length,
          contentPreview: contentPreview(content),
        },
        summary: `would create thread "${title}" in ${category} (${content.length} chars of body).`,
      });
      return;
    }

    const created = await apiFetch<CreatedRow>(
      `/api/projects/${encodeURIComponent(projectId)}/discussion`,
      { method: "POST", body: { title: flags.title!.trim(), content, category } }
    );

    if (wantsJson(flags)) {
      console.log(JSON.stringify(created, null, 2));
    } else {
      console.log(pc.green(`Created thread ${sanitizeInline(created.id)}`));
      console.log(pc.dim(AI_NOTE));
    }
  } catch (err) {
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

export async function runDiscussionReply(
  parentPostId: string,
  flags: DiscussionFlags
): Promise<void> {
  const cfg = await loadConfig();
  try {
    const projectId = resolveActiveProject(cfg, flags.project);
    const content = (await resolveContent(flags.content)).trim();
    if (!content) {
      reportError(new Error("--content must be non-empty."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }

    // a full UUID posts directly — only an 8-char prefix needs a lookup.
    // The server rejects non-UUIDs at request validation, and the POST validates that the
    // parent exists (its 404 is handled below), so no client-side pre-check is lost.
    const parentId = isUuid(parentPostId)
      ? parentPostId
      : (await resolveByPrefix(parentPostId, () => fetchPosts(projectId, parentPostId), "post"))
          .id;

    // After the parent resolves: replying under the wrong thread is the one way this command
    // does damage, and an 8-char prefix is exactly where that goes wrong.
    if (flags.dryRun) {
      reportDryRun(flags, {
        action: "discussion.reply",
        target: {
          project: projectId,
          parentId,
          contentChars: content.length,
          contentPreview: contentPreview(content),
        },
        summary: `would reply to ${shortId(parentId)} (${content.length} chars of body).`,
      });
      return;
    }

    const created = await apiFetch<CreatedRow>(
      `/api/projects/${encodeURIComponent(projectId)}/discussion`,
      { method: "POST", body: { parentId, content } }
    );

    if (wantsJson(flags)) {
      console.log(JSON.stringify(created, null, 2));
    } else {
      console.log(pc.green(`Replied to ${shortId(parentId)} (new post id: ${sanitizeInline(created.id)}).`));
      console.log(pc.dim(AI_NOTE));
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      reportError(err, {
        json: wantsJson(flags),
        message: `Parent post ${sanitizeInline(parentPostId)} not found.`,
      });
      return;
    }
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

export const DISCUSSION_HELP = {
  name: "discussion",
  summary: "Read project discussion threads and post / reply from the terminal.",
  body: [
    "Usage:",
    "  synchain discussion ls [--limit <n>] [--offset <n>] [--project <p>] [--json]",
    "  synchain discussion read <postId> [--project <p>] [--json]",
    "  synchain discussion post --title <t> --content <c|-> [--category <c>] [--project <p>] [--json] [--dry-run]",
    "  synchain discussion reply <postId> --content <c|-> [--project <p>] [--json] [--dry-run]",
    "",
    "Categories: mix, master, art, release, vocal, general (default general).",
    "`--content -` reads the post body from stdin (handy for piping in a file).",
    "",
    "`ls` is paginated: it lists root threads (default 50 per page, max 100) with a",
    "reply count each. Use --offset to page through (the footer prints the next",
    "--offset). `read <postId>` still shows the full thread tree.",
    "",
    "Every write made through a CLI key is stamped `is_ai_generated=true` on the",
    "server and rendered with an `[AI]` badge in the web UI (and in `ls` / `read`).",
  ].join("\n"),
};
