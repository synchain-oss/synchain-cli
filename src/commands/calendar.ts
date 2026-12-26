// SPDX-License-Identifier: MIT
import pc from "picocolors";
import { apiFetch, ApiError, reportError, resolveActiveProject, wantsJson } from "../api.js";
import { loadConfig } from "../config.js";
import { reportDryRun } from "../dry-run.js";
import { renderTable } from "../util/table.js";
import { idPrefixParam, isUuid, resolveByPrefix } from "../util/resolve-id.js";
import { sanitizeInline, shortId } from "../util/sanitize.js";

// Schedule tags the calendar API accepts (see docs/reference.md#calendar). The server has
// the final say; this list only powers argv validation and the --help text.
const TAGS = [
  "meeting",
  "mix",
  "master",
  "vocal",
  "review",
  "release",
  "arrange",
  "harmony",
  "custom",
] as const;
type Tag = (typeof TAGS)[number];

interface ScheduleEvent {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  startTime: string;
  endTime: string;
  tag: Tag;
  customTag: string | null;
  color: string | null;
  createdBy: string;
  createdAt: string;
  creatorName: string | null;
}

interface ScheduleListResponse {
  events: ScheduleEvent[];
  isAdmin: boolean;
}

interface ScheduleEventResponse {
  event: ScheduleEvent;
}

export interface CalendarFlags {
  title?: string;
  start?: string;
  end?: string;
  desc?: string;
  tag?: string;
  customTag?: string;
  from?: string;
  to?: string;
  project?: string;
  json?: boolean;
  dryRun?: boolean;
}

/**
 * Parses a date in ISO 8601 (with timezone) or local `YYYY-MM-DD HH:mm` form and
 * returns an ISO 8601 (UTC) string. Throws on unparseable input. Exported for tests.
 */
export function parseDateInput(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("Empty date value");

  // Local form: YYYY-MM-DD HH:mm (no timezone). Detect first so we don't hit the
  // UTC-treating "YYYY-MM-DDTHH:mm" parse some runtimes do.
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (localMatch) {
    const [, y, mo, d, h, mi, s] = localMatch;
    const dt = new Date(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      s ? Number(s) : 0
    );
    if (Number.isNaN(dt.getTime())) throw new Error(`Invalid date: ${input}`);
    return dt.toISOString();
  }

  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) {
    throw new Error(
      `Unrecognized date: ${input}. Use ISO 8601 (2026-06-01T10:00:00Z) or local "YYYY-MM-DD HH:mm".`
    );
  }
  return dt.toISOString();
}

function formatLocal(iso: string): string {
  const dt = new Date(iso);
  // Falling back to the raw string means an unparseable server timestamp is printed verbatim,
  // so the fallback -- not just the formatted branch -- has to be sanitized.
  if (Number.isNaN(dt.getTime())) return sanitizeInline(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function validateTag(t: string | undefined, fallback: Tag = "meeting"): Tag {
  if (!t) return fallback;
  if ((TAGS as readonly string[]).includes(t)) return t as Tag;
  throw new Error(`Invalid --tag "${t}". Must be one of: ${TAGS.join(", ")}.`);
}

/** Label a builtin tag or the free-text custom tag. */
function tagLabel(e: { tag: Tag; customTag: string | null }): string {
  return e.tag === "custom" ? (e.customTag ?? "custom") : e.tag;
}

export async function runCalendarAdd(flags: CalendarFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    if (!flags.title || !flags.title.trim()) {
      reportError(new Error("--title is required."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }
    if (!flags.start) {
      reportError(new Error("--start is required."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }
    if (!flags.end) {
      reportError(new Error("--end is required."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }
    const projectId = resolveActiveProject(cfg, flags.project);
    const tag = validateTag(flags.tag);
    if (tag === "custom" && !flags.customTag?.trim()) {
      reportError(new Error("--custom-tag is required when --tag is custom."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }

    const startTime = parseDateInput(flags.start!);
    const endTime = parseDateInput(flags.end!);
    if (new Date(endTime) <= new Date(startTime)) {
      reportError(new Error("End time must be after start time."), {
        json: wantsJson(flags),
        code: "invalid_time_range",
      });
      return;
    }

    const body: Record<string, unknown> = { title: flags.title!.trim(), startTime, endTime, tag };
    if (flags.desc !== undefined) body.description = flags.desc;
    if (tag === "custom") body.customTag = flags.customTag!.trim();

    // After validation and date normalisation: the most useful thing a rehearsal of `add` shows
    // is which instant a local "2026-06-01 10:00" was read as. `target.event` is the POST body.
    if (flags.dryRun) {
      reportDryRun(flags, {
        action: "calendar.add",
        target: { project: projectId, event: body },
        summary:
          `would create event ${String(body.title)} ` +
          `(${formatLocal(startTime)} → ${formatLocal(endTime)}, tag ${tag}).`,
      });
      return;
    }

    const result = await apiFetch<ScheduleEventResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/schedule`,
      { method: "POST", body }
    );

    if (wantsJson(flags)) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        pc.green(
          `Created event ${shortId(result.event.id)} (${formatLocal(result.event.startTime)} → ${formatLocal(result.event.endTime)})`
        )
      );
    }
  } catch (err) {
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

export async function runCalendarLs(flags: CalendarFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    const projectId = resolveActiveProject(cfg, flags.project);

    // Default window: next 30 days.
    const now = new Date();
    const fromIso = flags.from ? parseDateInput(flags.from) : now.toISOString();
    const toIso = flags.to
      ? parseDateInput(flags.to)
      : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const qs = new URLSearchParams({ startDate: fromIso, endDate: toIso });
    const result = await apiFetch<ScheduleListResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/schedule?${qs.toString()}`
    );

    if (wantsJson(flags)) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (!result.events || result.events.length === 0) {
      console.log(pc.dim("(no events in range)"));
      return;
    }
    const rows = result.events.map((e) => ({
      id: shortId(e.id),
      title: e.title,
      tag: tagLabel(e),
      start: formatLocal(e.startTime),
      end: formatLocal(e.endTime),
      creator: e.creatorName ?? "",
    }));
    console.log(
      renderTable(
        [
          { header: "id", key: "id" },
          { header: "title", key: "title" },
          { header: "tag", key: "tag" },
          { header: "start", key: "start" },
          { header: "end", key: "end" },
          { header: "creator", key: "creator" },
        ],
        rows
      )
    );
  } catch (err) {
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

/**
 * The events `input` may refer to. A server with `idPrefix` ignores the window and looks through
 * the whole project; one without it returns every event in the window (±1 year), so there an
 * event further away is not found (see idPrefixParam).
 */
async function fetchEventCandidates(projectId: string, input: string): Promise<ScheduleEvent[]> {
  const now = Date.now();
  const oneYearMs = 365 * 24 * 60 * 60 * 1000;
  const params = new URLSearchParams({
    startDate: new Date(now - oneYearMs).toISOString(),
    endDate: new Date(now + oneYearMs).toISOString(),
    ...idPrefixParam(input),
  });
  const res = await apiFetch<ScheduleListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/schedule?${params.toString()}`
  );
  return res.events;
}

export async function runCalendarEdit(eventId: string, flags: CalendarFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    const projectId = resolveActiveProject(cfg, flags.project);
    // edit always needs the full event record (the PATCH re-validates
    // the whole body, so we merge changes onto the current values), so a full UUID is
    // looked up too. rm, which needs only the id, skips the lookup (see runCalendarRm).
    const event = await resolveByPrefix(
      eventId,
      () => fetchEventCandidates(projectId, eventId),
      "event"
    );

    if (
      flags.title === undefined &&
      flags.desc === undefined &&
      flags.tag === undefined &&
      flags.customTag === undefined &&
      flags.start === undefined &&
      flags.end === undefined
    ) {
      reportError(
        new Error(
          "Nothing to update — pass at least one of --title, --start, --end, --desc, --tag, --custom-tag."
        ),
        { json: wantsJson(flags), code: "nothing_to_update" }
      );
      return;
    }

    // Synchain's PATCH validates the FULL event body, so merge changes onto the
    // existing event rather than sending a partial patch.
    const tag = flags.tag !== undefined ? validateTag(flags.tag, event.tag) : event.tag;
    const startTime = flags.start !== undefined ? parseDateInput(flags.start) : event.startTime;
    const endTime = flags.end !== undefined ? parseDateInput(flags.end) : event.endTime;
    if (new Date(endTime) <= new Date(startTime)) {
      reportError(new Error("End time must be after start time."), {
        json: wantsJson(flags),
        code: "invalid_time_range",
      });
      return;
    }
    const customTag =
      flags.customTag !== undefined ? flags.customTag.trim() : (event.customTag ?? undefined);
    if (tag === "custom" && !customTag) {
      reportError(new Error("--custom-tag is required when the tag is custom."), {
        json: wantsJson(flags),
        code: "missing_option",
      });
      return;
    }
    // Guard the inverse: --custom-tag on a non-custom event would be silently dropped
    // from the PATCH body below yet still print "Updated" — a false success. Fail loudly.
    if (flags.customTag !== undefined && tag !== "custom") {
      reportError(
        new Error(
          `--custom-tag only applies to custom-tagged events (this event's tag is "${sanitizeInline(tag)}"). ` +
            "Pass --tag custom together with --custom-tag."
        ),
        { json: wantsJson(flags), code: "invalid_option" }
      );
      return;
    }

    const body: Record<string, unknown> = {
      title: flags.title !== undefined ? flags.title : event.title,
      startTime,
      endTime,
      tag,
    };
    const description = flags.desc !== undefined ? flags.desc : event.description;
    if (description !== null && description !== undefined) body.description = description;
    if (tag === "custom") body.customTag = customTag;

    // After resolve, merge and validate: `changes` is the full body PATCH would send.
    if (flags.dryRun) {
      reportDryRun(flags, {
        action: "calendar.edit",
        target: {
          project: projectId,
          event: { id: event.id, title: event.title, tag: event.tag },
          changes: body,
        },
        summary:
          `would update event ${shortId(event.id)} (${event.title}) to ${String(body.title)} ` +
          `(${formatLocal(startTime)} → ${formatLocal(endTime)}, tag ${tag}).`,
      });
      return;
    }

    const result = await apiFetch<ScheduleEventResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/schedule/${encodeURIComponent(event.id)}`,
      { method: "PATCH", body }
    );

    if (wantsJson(flags)) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(pc.green(`Updated event ${shortId(result.event.id)}.`));
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      reportError(err, {
        json: wantsJson(flags),
        message: "Only the creator or a project admin can edit this event.",
      });
      return;
    }
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

export async function runCalendarRm(eventId: string, flags: CalendarFlags): Promise<void> {
  const cfg = await loadConfig();
  try {
    const projectId = resolveActiveProject(cfg, flags.project);
    // a full UUID is DELETE-able directly — only an 8-char prefix needs a lookup.
    const resolvedId = isUuid(eventId)
      ? eventId
      : (await resolveByPrefix(eventId, () => fetchEventCandidates(projectId, eventId), "event"))
          .id;

    // Same resolution path as the real run, minus the DELETE. A full UUID is not looked up:
    // on a server without `idPrefix` the +-1 year window would miss events outside it, reporting
    // "no such event" for one the real DELETE would remove.
    if (flags.dryRun) {
      reportDryRun(flags, {
        action: "calendar.rm",
        target: { project: projectId, event: { id: resolvedId } },
        summary: `would delete event ${shortId(resolvedId)} from project ${projectId}.`,
      });
      return;
    }

    await apiFetch(
      `/api/projects/${encodeURIComponent(projectId)}/schedule/${encodeURIComponent(resolvedId)}`,
      { method: "DELETE" }
    );
    if (wantsJson(flags)) {
      console.log(JSON.stringify({ deleted: { id: resolvedId } }, null, 2));
    } else {
      console.log(pc.green(`Deleted event ${shortId(resolvedId)}.`));
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      reportError(err, {
        json: wantsJson(flags),
        message: "Only the creator or a project admin can delete this event.",
      });
      return;
    }
    // The full-UUID short-circuit hits DELETE without resolving first, so a missing
    // event surfaces as the endpoint's 404 rather than resolveByPrefix's "No event
    // matches". Map it to the same friendly message the prefix path prints.
    if (err instanceof ApiError && err.status === 404) {
      reportError(err, {
        json: wantsJson(flags),
        message: `No event matches "${sanitizeInline(eventId)}".`,
      });
      return;
    }
    reportError(err, { json: wantsJson(flags) });
    return;
  }
}

export const CALENDAR_HELP = {
  name: "calendar",
  summary: "Create, list, edit, and remove calendar events.",
  body: [
    "Usage:",
    "  synchain calendar add --title <t> --start <date> --end <date> [--dry-run]",
    "                        [--desc <d>] [--tag <tag>] [--custom-tag <c>]",
    "                        [--project <p>] [--json]",
    "  synchain calendar ls [--from <date>] [--to <date>] [--project <p>] [--json]",
    "  synchain calendar edit <eventId> [--title] [--start] [--end] [--desc] [--tag] [--dry-run]",
    "                                    [--custom-tag] [--project <p>] [--json]",
    "  synchain calendar rm <eventId> [--project <p>] [--json] [--dry-run]",
    "",
    "Tags: meeting, mix, master, vocal, review, release, arrange, harmony, custom.",
    "Use --custom-tag with `--tag custom` for a free-text label.",
    "",
    "Date input accepts ISO 8601 (2026-06-01T10:00:00Z) or local `YYYY-MM-DD HH:mm`",
    "(parsed in your machine's timezone). `ls` defaults to the next 30 days.",
    "",
    "Only the event creator or a project admin may edit or remove an event.",
    "`--dry-run` on add/edit/rm validates and resolves, then prints the exact body or",
    "id it would send, and sends no write (see `synchain help safety`).",
  ].join("\n"),
};
