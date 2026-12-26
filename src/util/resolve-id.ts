// SPDX-License-Identifier: MIT
/**
 * User-typed id input → one concrete record.
 *
 * ⚠ **The two namespaces must be resolved separately** (the core constraint the custom
 * project ID feature introduces). A project now has two references a human can write:
 * its canonical UUID (matchable by **prefix**) and the short custom ID claimed on the
 * web (matched **exactly**, never by prefix). They must never share one `startsWith`
 * candidate pool — otherwise a short custom ID that happens to be made of hex
 * characters would both "match project A's custom ID exactly" and "match project B's
 * UUID by prefix", and `project use` would silently switch to the wrong project.
 * Landing on the wrong object via prefix is the one class of mistake in this CLI that
 * **silently destroys someone else's work** (the "Safe trial runs" section of
 * `docs/install-for-agents.md` — `--dry-run` shows what a prefix resolved to — exists for it).
 *
 * ℹ️ The server already forbids that overlap wholesale: claiming a custom ID rejects
 * every string that could be a legal prefix of some UUID, so by design the two
 * namespaces are disjoint. **This file deliberately does not lean on that guarantee.**
 * The CLI ships as an independently released npm package with no auto-publish, so the
 * version on a user's machine lags the server indefinitely; the server rules may also
 * relax later, and rows written before a tightening are never re-validated. Keeping the
 * test local, with each lane on its own path, is the only form that does not depend on
 * two release cadences staying in step.
 *
 * ℹ️ Every server-derived string interpolated into an error below goes through
 * `sanitizeInline` first. These messages are printed straight to stderr by `formatApiError`,
 * which does no sanitizing of its own, and a project id or custom ID is content any admin of
 * that project controls — an unsanitized one is a terminal-escape injection vector.
 */

import { sanitizeInline, shortId } from "./sanitize.js";

/**
 * Why an id could not be settled, as the JSON error envelope's `code`.
 *   - `id_not_found`: nothing matches (exit 5, like a 404: use another id);
 *   - `ambiguous_id`: more than one record matches (exit 2: pass more of the id);
 *   - `no_project_selected`: no project given at all (exit 2: pass `--project`).
 */
export type IdResolutionCode = "id_not_found" | "ambiguous_id" | "no_project_selected";

/**
 * The id a command should act on could not be settled. A class of its own so that `reportError`
 * can tell it from a local IO failure: both are plain `Error`s otherwise, and both would end up
 * as `client_error` with exit code 1, which tells an agent nothing about what to do next.
 */
export class IdResolutionError extends Error {
  readonly code: IdResolutionCode;

  constructor(message: string, code: IdResolutionCode) {
    super(message);
    this.name = "IdResolutionError";
    this.code = code;
  }
}

/** Canonical 36-char UUID (the id shape Synchain stores for every record). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The `synchain-` display prefix. When a project has **no** custom ID, the web "Copy ID"
 * button yields `synchain-<uuid>`, so pasting that back into the CLI has to work. Same
 * rule as that side: after stripping, the remainder is accepted **only** if it is a
 * complete UUID — a partial remainder is never treated as an alias and probed.
 */
const SYNCHAIN_PREFIX_RE = /^synchain-/i;

/**
 * True when `input` is already a full canonical UUID (not just an 8-char prefix).
 * Lets a command skip the project-wide fetch that prefix resolution needs and hit
 * the single-resource endpoint directly.
 *
 * The explicit 36-char length guard is load-bearing: regex `$` (no `m` flag) also
 * matches just before a trailing "\n", so `UUID_RE.test("<uuid>\n")` alone returns
 * true. A stray newline must NOT short-circuit — it would be URL-encoded into the
 * id and 404 — so a padded input falls through to normal prefix resolution instead.
 */
export function isUuid(input: string): boolean {
  return input.length === 36 && UUID_RE.test(input);
}

/** Shortest prefix the API's `idPrefix` accepts: the first UUID group, which is what `ls` prints. */
const ID_PREFIX_MIN = 8;

/**
 * The `idPrefix` query parameter for a list request made to resolve `input`, or nothing when
 * `input` is not a UUID prefix of at least 8 characters (the API answers 400 to those).
 *
 * Always send it **together with** the parameters the full listing needs, and always match the
 * answer with {@link resolveByPrefix}. A server that knows `idPrefix` returns only the matching
 * records (a handful at most) from the whole project; an older one ignores the parameter and
 * returns the full list. The caller cannot tell which it was, and does not have to.
 */
export function idPrefixParam(input: string): { idPrefix?: string } {
  if (input.length < ID_PREFIX_MIN) return {};
  // Padding to a whole UUID checks the characters, the hyphen positions and the length at once.
  const padded = input + "00000000-0000-0000-0000-000000000000".slice(input.length);
  return isUuid(padded) ? { idPrefix: input } : {};
}

/**
 * Resolve a user-supplied id input (8-char prefix OR full UUID) to a full record
 * by fetching a list of candidates and matching.
 *
 * Resolution order:
 *   1. exact id match  → return that record
 *   2. unique prefix match (record.id.startsWith(input)) → return it
 *   3. zero matches → throw `No <label> matches "<input>".`
 *   4. multiple matches → throw `<label> prefix "<input>" is ambiguous (matches N).`
 *
 * ⚠ The candidate pool here is **UUIDs only**. A project's short custom ID goes through
 * the separate lane in {@link resolveProjectRef}; mixing a second namespace into this
 * `startsWith` pool is the red line described at the top of this file.
 */
export async function resolveByPrefix<T extends { id: string }>(
  input: string,
  fetchAll: () => Promise<T[]>,
  label: string
): Promise<T> {
  const all = await fetchAll();
  const exact = all.find((x) => x.id === input);
  if (exact) return exact;
  const matches = all.filter((x) => x.id.startsWith(input));
  if (matches.length === 1) return matches[0]!;
  // Echoed back sanitized, for the same reason the three messages in `resolveProjectRef` are:
  // in text mode `reportError` prints an error's message as is -- `formatApiError` sanitizes
  // only an ApiError's body, so a message like this one gets none of that. `input`
  // is argv (self-inflicted rather than cross-tenant), but two resolvers in one file disagreeing
  // about whether their echoed input is safe is worse than either answer on its own.
  if (matches.length === 0) {
    throw new IdResolutionError(
      `No ${label} matches "${sanitizeInline(input)}".`,
      "id_not_found"
    );
  }
  throw new IdResolutionError(
    `${label} prefix "${sanitizeInline(input)}" is ambiguous (matches ${matches.length}). Use more characters or the full UUID.`,
    "ambiguous_id"
  );
}

/**
 * A project row that can be resolved by custom ID. The shape mirrors `projects[]` in the
 * `/api/user/me` response.
 */
export interface ProjectRefRecord {
  id: string;
  /** The short custom ID claimed on the web. Older servers omit the key entirely. */
  customId?: string | null;
}

/**
 * Fold a possibly-absent custom ID into a comparable form; empty or whitespace-only
 * counts as absent.
 *
 * **Folds only, never validates**: `trim` → `NFKC` → `toLowerCase`. It deliberately
 * stops there — rejecting non-ASCII, checking the shape, screening reserved words all
 * answer "may this string be claimed?", which is the server's job alone. All this needs
 * is to move whatever the user typed onto the same plane the server actually stores, and
 * then compare for equality. Copying the claim rules into this package would only let
 * two independently released artifacts drift apart.
 *
 * NFKC is load-bearing, not decorative: the canonical string the server stores is itself
 * post-NFKC. `ｍｙ－ｂａｎｄ` typed on a CJK IME (full-width m, full-width hyphen) folds
 * to `my-band` and resolves fine in a browser; without folding here the same pasted
 * string would open on the web and report "no such project" in the terminal.
 * Say-it-out-loud, paste-it-anywhere is the entire point of the feature — two entry
 * points disagreeing about one string is not acceptable.
 */
function refKey(value: string | null | undefined): string | null {
  const trimmed = value?.trim().normalize("NFKC").toLowerCase();
  return trimmed ? trimmed : null;
}

/**
 * The **spoken form** key of a custom ID: `refKey` with hyphens removed, matching the
 * server's own uniqueness key (its global uniqueness rule is built on the hyphen-stripped
 * form, so claiming `neon-tide` also locks `neontide`, and either spelling resolves to
 * the same project).
 *
 * **Why the hyphens must go**: the whole reason that rule exists is the spoken channel.
 * Someone reads "neon tide" to you over the phone and you cannot hear whether they typed
 * a hyphen. Comparing `customId` byte-for-byte makes the CLI answer the opposite of the
 * browser for one and the same string — the web page opens, while
 * `synchain project use neontide` says `No project matches`. Reproduced against a live
 * deployment on 2026-09-05; this function is the fix.
 *
 * Uniqueness is the server's guarantee, so at most one row in a given user's project
 * list can match.
 *
 * ⚠ **Never compare a key built with this against an id that has not been stripped too.**
 * UUIDs carry their own hyphens, so a stripped key tested against a raw id silently stops
 * matching (`dddd44444444` is not a prefix of `dddd4444-4444-…`). Either both sides are in
 * the spoken form or neither is — the cross-namespace gate in {@link resolveProjectRef}
 * strips both, and the UUID lane strips neither.
 */
function slugKeyOf(value: string | null | undefined): string | null {
  const key = refKey(value)?.replace(/-/g, "");
  return key ? key : null;
}

/**
 * A project's short reference for **human-facing output**: its custom ID when it has one,
 * otherwise the first 8 characters of the UUID.
 *
 * Deliberately paired with {@link resolveProjectRef}: "copy the column `project ls`
 * printed into `project use`" is the most frequent interaction in this command group, so
 * every shape printed here must be one that side accepts.
 *
 * ⚠ The guarantee stops at "accepts" — it is **not** "always lands on this row". The
 * 8-char fallback is only a slice of a UUID, and prefixes can collide: two projects may
 * share their first 8 characters, or another project's custom ID may happen to equal
 * those 8 characters. Pasting it back then yields an **ambiguity error** (both candidates
 * are named and the full UUID is demanded), never a silent landing on someone else's
 * project. Stopping to ask is the only thing this pair promises; the full UUID is always
 * in `project ls --json` under `projects[].id`.
 */
export function projectRefLabel(p: ProjectRefRecord): string {
  const custom = p.customId?.trim();
  // Both branches sanitize. Every caller happens to sanitize the result again today, but a
  // function whose two branches disagree about whether its output is safe is the exact shape
  // this file spent a release removing everywhere else.
  return custom && custom.length > 0 ? sanitizeInline(custom) : shortId(p.id);
}

/**
 * Resolve user input to a project, with **custom IDs and UUIDs on separate lanes**.
 *
 * Priority (the order is load-bearing):
 *   1. **custom ID, exact** — compares `customId` only, never a prefix;
 *   2. strip a `synchain-` display prefix (the remainder must be a full UUID, otherwise
 *      the input passes through untouched);
 *   3. UUID, exact;
 *   4. UUID, unique prefix.
 *
 * Why an exact custom ID outranks a UUID prefix: **a whole identifier beats a partial
 * one** — the same principle as "exact id beats prefix" inside {@link resolveByPrefix}.
 * A full UUID and a full custom ID cannot fight over one input either: custom IDs cap at
 * 24 characters, UUIDs are always 36.
 *
 * ⚠ Priority settles **who is consulted first**, not **collisions**. The two namespaces
 * can shadow each other in both directions:
 *   - a custom ID hides someone else's UUID prefix (`cafe` is A's custom ID and also a
 *     prefix of B's UUID);
 *   - and the reverse — `project ls` prints exactly `B.id.slice(0, 8)` for a project with
 *     no custom ID, and that string may well equal A's custom ID, so **one table can
 *     print the same identifier on two rows**.
 * Neither direction may be waved through by ordering: picking either one is guessing on
 * the user's behalf, and the price of guessing wrong is every later `files rm` landing in
 * someone else's project. So after a custom-ID hit we **still** look at the UUID pool, and
 * a collision stops with an ambiguity error that names both sides.
 *
 * Why that gate never fires today: any legal prefix of a UUID is either pure hex, or hex
 * runs with hyphens sitting on UUID separator positions — and the server rejects both
 * shapes outright when a custom ID is claimed, so a **server-legal** custom ID cannot be a
 * prefix of any UUID. The gate exists for the premise stated at the top of this file: rows
 * written before the rules tightened, and user machines running behind the server.
 */
export async function resolveProjectRef<T extends ProjectRefRecord>(
  input: string,
  fetchAll: () => Promise<T[]>
): Promise<T> {
  // Trim **once**, up front, so both lanes are equally forgiving of paste artifacts. Before
  // this, `" my-band "` resolved (refKey trims as part of building its comparison key) while
  // `" <uuid> "` did not (the UUID lane compares raw bytes) — an asymmetry with no
  // justification, since "paste it anywhere" is the whole point of the feature and a UUID
  // copied out of a JSON blob routinely carries a trailing newline.
  //
  // This does not weaken `isUuid`'s length guard: that guard exists so a *padded* string is
  // never short-circuited into a single-resource URL, and trimming here means it is simply
  // never handed one.
  const raw = input.trim();
  if (!raw) {
    // Guarded explicitly rather than left to fall through: an empty string is a prefix of
    // every id, so the UUID lane would answer `prefix "" is ambiguous (matches N)`, which
    // tells the user nothing about what they actually did wrong.
    // Placed **before** `fetchAll()`: nothing a project list could contain changes this
    // answer, so an input this malformed should not depend on fetching one. (Today's only
    // caller has already fetched by the time it gets here and passes a closure over the
    // result, so no request is actually saved -- the ordering is about keeping argument
    // validation separate from lookup failure, and about a lazy `fetchAll` costing nothing.)
    // The message quotes `raw`, the same string the two ambiguity errors below quote.
    throw new IdResolutionError(
      `No project matches "${sanitizeInline(raw)}".`,
      "id_not_found"
    );
  }

  const all = await fetchAll();

  // (1) Custom-ID match — its own candidate pool, with no UUID mixed in. Compared on the
  // **spoken form** (hyphens stripped, the same key the server uses), not byte-for-byte:
  // `neontide` must hit `neon-tide`, or the CLI and the browser answer one string
  // differently.
  // Still guarded: a non-empty input can fold to an empty slug key when it is all hyphens
  // (`---`). Without the guard such an input would "exactly match" every project that has
  // no custom ID at all.
  const wantedSlug = slugKeyOf(raw); // spoken-form key: hyphens stripped
  if (wantedSlug) {
    const hits = all.filter((p) => slugKeyOf(p.customId) === wantedSlug);
    if (hits.length > 1) {
      // A custom ID points at exactly one project server-side, so this branch should be
      // unreachable; if it ever is reached we still stop and ask rather than pick the
      // first (the same stance as the ambiguity branch in `resolveByPrefix`). The wording
      // deliberately differs from the UUID one — the next action differs too, since there
      // are no "more characters" to add here.
      throw new IdResolutionError(
        `Custom ID "${sanitizeInline(raw)}" is ambiguous (matches ${hits.length} projects). Use the full UUID instead.`,
        "ambiguous_id"
      );
    }
    if (hits.length === 1) {
      const hit = hits[0]!;
      // Cross-namespace shadow check (see above): after a hit we **must** look at the UUID
      // pool too. Both comparisons use folded keys, not the raw input — canonical ids are
      // lowercase, so testing an upper-case input with `startsWith` would simply miss, and
      // missing is the very outcome this gate exists to prevent.
      //
      // **Both sides are folded to the spoken form, and that is the whole point.** Lane (1)
      // has just declared `ca-fe` and `cafe` to be one and the same identifier — that is what
      // matching on the spoken form *means*. A gate must be at least as broad as the lane it
      // guards, or the user chooses between "warned" and "silently landed on another project"
      // by guessing where a hyphen goes.
      //
      // Folding only one side is not enough, and gets it wrong in both directions:
      //   - comparing the literal input against the literal id misses `ca-fe` when the id
      //     starts `cafe`;
      //   - comparing the *stripped* input against the literal id misses `dddd44444444` when
      //     the id is `dddd4444-4444-…`, because the id's own hyphens are still in the way.
      // The second miss is the worse one: the spoken channel is exactly where hyphens get
      // dropped, so the unprotected spelling would be the one people actually type.
      //
      // Stripping both sides subsumes the literal test outright: removing hyphens is a
      // homomorphism, so if the literal input prefixes an id, the stripped input prefixes the
      // stripped id too. One comparison, no asymmetry left.
      //
      // This can only ever produce **more** ambiguity errors, never resolve to a different
      // project — it widens "stop and ask", nothing else. And it stays quiet in practice: a
      // stripped UUID is 32 pure hex characters, so a custom ID containing any non-hex
      // character cannot prefix one. Only the hex-shaped strings that create the hazard in
      // the first place ever reach this branch.
      // Folded with `slugKeyOf` on both sides rather than a hand-written `replace(/-/g, "")`:
      // that shortcut folds hyphens but not case, and one dimension folded on the left while
      // four are folded on the right is the same asymmetry one level down. `projectRefLabel`
      // prints an id verbatim, so an upper-case id would print a `ref` that lane (1) folds and
      // matches while the gate does not -- the "one table, two rows, same identifier" case,
      // walked straight past. (The UUID lane not folding case is harmless by comparison: there
      // a failure to fold yields `No project matches`, whereas here it yields a *result*.)
      const shadowed = all.filter((p) => p !== hit && (slugKeyOf(p.id) ?? "").startsWith(wantedSlug));
      if (shadowed.length > 0) {
        throw new IdResolutionError(
          `"${sanitizeInline(raw)}" is ambiguous: it is the custom ID of project ${sanitizeInline(
            hit.id
          )} and also a UUID prefix of ${shadowed
            .map((p) => sanitizeInline(p.id))
            .join(", ")}. Use the full UUID instead.`,
          "ambiguous_id"
        );
      }
      return hit;
    }
  }

  // (2) `synchain-<uuid>`: what the web "Copy ID" button yields for a project that has no
  // custom ID.
  const stripped = raw.replace(SYNCHAIN_PREFIX_RE, "");
  const bare = stripped !== raw && isUuid(stripped) ? stripped : raw;

  // (3)(4) Hand back to the UUID lane. **Only a string already proven to be a full UUID is
  // case-folded**: UUIDs are case-insensitive, but the comparisons below are byte-wise
  // `===` / `startsWith` against all-lowercase canonical ids — without folding, an
  // upper-case UUID would be "recognised as a UUID" and then "not found", while the same
  // string works via `--project`. Conversely, **a prefix is never folded**: it is just an
  // unproven run of bytes, and `toLowerCase` would change its meaning.
  const candidate = isUuid(bare) ? bare.toLowerCase() : bare;
  return resolveByPrefix(candidate, async () => all, "project");
}
