// SPDX-License-Identifier: MIT
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IdResolutionError } from "../util/resolve-id.js";

/**
 * Id resolution against both kinds of server: one that knows `idPrefix` and returns only the
 * matches, and an older one that ignores the parameter and returns the full list. Every command
 * has to end up on the same record either way.
 *
 * The fake server below is the documented contract, not canned answers: a command that stops
 * sending the parameter, or stops sending the older ones next to it, gets a different list back.
 */

const { apiFetch, reportError } = vi.hoisted(() => ({ apiFetch: vi.fn(), reportError: vi.fn() }));

vi.mock("../api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api.js")>();
  return { ...actual, apiFetch, reportError };
});

const PROJECT = "11111111-2222-3333-4444-555555555555";

vi.mock("../config.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../config.js")>();
  return {
    ...actual,
    loadConfig: vi.fn(async () => ({ baseUrl: "https://api.test", token: "t" })),
  };
});

const ID = "a1b2c3d4-0000-4000-8000-000000000001";
const TWIN = "a1b2c3d4-0000-4000-8000-000000000002";
const OTHER = "e1e2e3e4-0000-4000-8000-000000000003";
/** An event five years out: outside the ±1 year window the CLI asks for. */
const FAR = "0f0f0f0f-0000-4000-8000-000000000004";

const DAY = 24 * 60 * 60 * 1000;
const at = (days: number): string => new Date(Date.now() + days * DAY).toISOString();

const FULL_LIST_SIZE = 3;
const LISTS: Record<string, { key: string; rows: Array<Record<string, unknown> & { id: string }> }> = {
  files: {
    key: "files",
    // In a folder, so only `all=1` lists them on an older server.
    rows: [ID, TWIN, OTHER].map((id) => ({ id, name: `${id}.wav`, size: 1, folderId: OTHER })),
  },
  folders: {
    key: "folders",
    rows: [ID, TWIN, OTHER].map((id) => ({ id, name: `dir-${id}`, parentId: null })),
  },
  schedule: {
    key: "events",
    rows: [ID, TWIN, OTHER, FAR].map((id) => ({
      id,
      title: `event-${id}`,
      description: null,
      startTime: at(id === FAR ? 5 * 365 : 1),
      endTime: at(id === FAR ? 5 * 365 + 1 : 2),
      tag: "mix",
      customTag: null,
    })),
  },
  discussion: {
    key: "posts",
    rows: [ID, TWIN, OTHER].map((id) => ({ id, parentId: null, content: "x" })),
  },
};

let knowsIdPrefix: boolean;
let requests: Array<{ resource: string; params: URLSearchParams; returned: number }>;
let stdout: string[];

function serve(pathAndQuery: string, init?: { method?: string }): unknown {
  if ((init?.method ?? "GET") !== "GET") throw new Error(`unexpected write: ${pathAndQuery}`);
  const url = new URL(pathAndQuery, "https://api.test");
  const resource = url.pathname.split("/").pop()!;
  const { key, rows } = LISTS[resource]!;
  const q = url.searchParams;
  const prefix = q.get("idPrefix");
  let out = rows;
  if (knowsIdPrefix && prefix !== null) {
    if (!/^[0-9a-f]{8}(-|$)/i.test(prefix)) throw new Error(`400 invalid_id_prefix: ${prefix}`);
    out = rows.filter((r) => r.id.startsWith(prefix.toLowerCase()));
  } else if (resource === "files") {
    out = q.get("all") === "1" ? rows : [];
  } else if (resource === "schedule") {
    out = rows.filter(
      (r) => String(r.startTime) <= q.get("endDate")! && String(r.endTime) >= q.get("startDate")!
    );
  }
  requests.push({ resource, params: q, returned: out.length });
  return { [key]: out };
}

beforeEach(() => {
  requests = [];
  stdout = [];
  apiFetch.mockReset().mockImplementation(async (p: string, init?: { method?: string }) => serve(p, init));
  reportError.mockReset();
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    stdout.push(args.map(String).join(" "));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

const flags = { project: PROJECT, dryRun: true, json: true };

/** Every command that resolves an id, run as a dry run: it resolves, prints the id, and stops. */
const COMMANDS: Array<{
  name: string;
  resource: string;
  /** A full UUID is looked up too, because the command needs the record. */
  looksUpFullId: boolean;
  run: (id: string) => Promise<void>;
}> = [
  {
    name: "files rm",
    resource: "files",
    looksUpFullId: true,
    run: async (id) => (await import("../commands/files.js")).runFilesRm(id, flags),
  },
  {
    name: "files rename",
    resource: "files",
    looksUpFullId: true,
    run: async (id) => (await import("../commands/files.js")).runFilesRename(id, "new.wav", flags),
  },
  {
    name: "files mv",
    resource: "files",
    looksUpFullId: true,
    run: async (id) => (await import("../commands/files.js")).runFilesMv(id, { ...flags, to: "root" }),
  },
  {
    name: "files mv --to",
    resource: "folders",
    looksUpFullId: true,
    run: async (id) => (await import("../commands/files.js")).runFilesMv(OTHER, { ...flags, to: id }),
  },
  {
    name: "folders rm",
    resource: "folders",
    looksUpFullId: true,
    run: async (id) => (await import("../commands/folders.js")).runFoldersRm(id, flags),
  },
  {
    name: "calendar edit",
    resource: "schedule",
    looksUpFullId: true,
    run: async (id) =>
      (await import("../commands/calendar.js")).runCalendarEdit(id, { ...flags, title: "new" }),
  },
  {
    name: "calendar rm",
    resource: "schedule",
    looksUpFullId: false,
    run: async (id) => (await import("../commands/calendar.js")).runCalendarRm(id, flags),
  },
  {
    name: "discussion reply",
    resource: "discussion",
    looksUpFullId: false,
    run: async (id) =>
      (await import("../commands/discussion.js")).runDiscussionReply(id, { ...flags, content: "hi" }),
  },
];

const lookups = (resource: string) => requests.filter((r) => r.resource === resource);

function reported(): IdResolutionError {
  expect(reportError).toHaveBeenCalledTimes(1);
  const err: unknown = reportError.mock.calls[0]![0];
  expect(err).toBeInstanceOf(IdResolutionError);
  return err as IdResolutionError;
}

describe.each(COMMANDS)("$name", ({ resource, looksUpFullId, run }) => {
  describe.each([
    { server: "with idPrefix", knows: true },
    { server: "without idPrefix (older)", knows: false },
  ])("server $server", ({ knows }) => {
    beforeEach(() => {
      knowsIdPrefix = knows;
    });

    it("a unique prefix resolves to the full id", async () => {
      const unique = "e1e2e3e4";
      await run(unique);

      expect(reportError).not.toHaveBeenCalled();
      expect(stdout.join("\n")).toContain(OTHER);
      expect(lookups(resource).at(-1)).toMatchObject({ returned: knows ? 1 : FULL_LIST_SIZE });
      expect(lookups(resource).at(-1)!.params.get("idPrefix")).toBe(unique);
    });

    it("a full UUID resolves to exactly that record", async () => {
      await run(ID);

      expect(reportError).not.toHaveBeenCalled();
      expect(stdout.join("\n")).toContain(ID);
      const sent = lookups(resource).filter((r) => r.params.get("idPrefix") === ID);
      expect(sent.map((r) => r.returned)).toEqual(looksUpFullId ? [knows ? 1 : FULL_LIST_SIZE] : []);
    });

    it("an ambiguous prefix is ambiguous_id, with the same message", async () => {
      await run("a1b2c3d4");

      const err = reported();
      expect(err.code).toBe("ambiguous_id");
      expect(err.message).toMatch(
        /^\w+ prefix "a1b2c3d4" is ambiguous \(matches 2\)\. Use more characters or the full UUID\.$/
      );
      expect(stdout).toEqual([]);
    });

    it("no match is id_not_found, with the same message", async () => {
      await run("deadbeef");

      const err = reported();
      expect(err.code).toBe("id_not_found");
      expect(err.message).toMatch(/^No \w+ matches "deadbeef"\.$/);
    });

    it("a prefix the API would refuse goes without the parameter and still resolves", async () => {
      await run("e1e2");

      expect(reportError).not.toHaveBeenCalled();
      expect(stdout.join("\n")).toContain(OTHER);
      expect(lookups(resource).at(-1)!.params.has("idPrefix")).toBe(false);
    });
  });
});

describe("events outside the ±1 year window", () => {
  const edit = async (id: string): Promise<void> =>
    (await import("../commands/calendar.js")).runCalendarEdit(id, { ...flags, title: "new" });

  it.each([["prefix", "0f0f0f0f"], ["full UUID", FAR]])("found by %s with idPrefix", async (_n, id) => {
    knowsIdPrefix = true;
    await edit(id);
    expect(reportError).not.toHaveBeenCalled();
    expect(stdout.join("\n")).toContain(FAR);
  });

  it("not found on an older server, as before", async () => {
    knowsIdPrefix = false;
    await edit("0f0f0f0f");
    expect(reported().code).toBe("id_not_found");
  });
});

describe("requests that are not lookups keep their old URL", () => {
  it("folders ls, and discussion read (which prints the whole thread)", async () => {
    knowsIdPrefix = true;
    await (await import("../commands/folders.js")).runFoldersLs(undefined, { project: PROJECT });
    await (await import("../commands/discussion.js")).runDiscussionRead("e1e2e3e4", flags);

    expect(apiFetch.mock.calls.map((c) => c[0])).toEqual([
      `/api/projects/${PROJECT}/folders`,
      `/api/projects/${PROJECT}/discussion`,
    ]);
    expect(reportError).not.toHaveBeenCalled();
  });
});
