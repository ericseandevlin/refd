import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));

const { HttpError } = await import("@/lib/api");
const { ERR, LEGACY_VERSIONS, describeTool, handleMcp, toolsFor } = await import("./protocol");
type McpCtx = import("./protocol").McpCtx;
type McpTool = import("./protocol").McpTool;

/** Unit tests for the protocol handler (#2936). The route test in src/app/api/mcp covers it end to end with a real board. */

const run = vi.fn<McpTool["run"]>(async () => ({ ok: true }));
const TOOLS: McpTool[] = [
  { name: "read_one", title: "Read one", description: "Reads", input: z.object({ id: z.string().min(3) }), write: false, run },
  { name: "change_one", title: "Change one", description: "Writes", input: z.object({}), write: true, run },
  { name: "drop_one", title: "Drop one", description: "Deletes", input: z.object({}), write: true, annotations: { destructiveHint: true, idempotentHint: true }, run },
  { name: "draft_one", title: "Draft one", description: "Auto-apply", input: z.object({}), write: true, autoApply: true, run },
];
const ctx: McpCtx = { userId: "u1", scope: "write", autoApply: false };
const modern = (extra: Record<string, unknown> = {}) => ({ ...extra, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } });
const send = (method: string, params?: unknown, h: Record<string, string> = {}, c: McpCtx = ctx) =>
  handleMcp({ jsonrpc: "2.0", id: 7, method, ...(params === undefined ? {} : { params }) }, new Headers(h), c, TOOLS) as Promise<{ status: number; body: ReturnType<typeof JSON.parse> }>;
const callTool = async (name: string, args?: unknown) => (await send("tools/call", { name, arguments: args })).body;

describe("handleMcp messages (#2936)", () => {
  it("refuses a batch and a body that isn't an object", async () => {
    for (const [raw, message] of [
      [[{ jsonrpc: "2.0", id: 1, method: "ping" }], "Batches aren't supported"],
      ["ping", "Expected a JSON-RPC message"],
      [null, "Expected a JSON-RPC message"],
      [3, "Expected a JSON-RPC message"],
    ] as const) {
      const r = await handleMcp(raw, new Headers(), ctx, TOOLS);
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ jsonrpc: "2.0", id: null, error: { code: ERR.invalidRequest, message } });
    }
  });

  it("gives a modern initialize and an unknown method 404, a legacy unknown method 200, both -32601", async () => {
    for (const method of ["initialize", "resources/list"]) {
      const r = await send(method, modern());
      expect(r.status).toBe(404);
      expect(r.body.error).toMatchObject({ code: ERR.methodNotFound, message: `Method not found: ${method}` });
    }
    const legacy = await send("resources/list");
    expect(legacy.status).toBe(200);
    expect(legacy.body).toMatchObject({ id: 7, error: { code: ERR.methodNotFound } });
  });

  it("answers a legacy initialize it can't match with the newest legacy version", async () => {
    for (const protocolVersion of ["1999-01-01", undefined, 5]) {
      const r = await send("initialize", { protocolVersion });
      expect(r.body.result.protocolVersion).toBe(LEGACY_VERSIONS[0]);
    }
    expect((await send("initialize", { protocolVersion: "2025-03-26" })).body.result.protocolVersion).toBe("2025-03-26");
  });

  it("refuses a modern version it doesn't support and a legacy header it doesn't know", async () => {
    const m = await send("ping", { _meta: { "io.modelcontextprotocol/protocolVersion": "2025-11-25" } });
    expect(m).toMatchObject({ status: 400, body: { error: { code: ERR.unsupportedVersion, data: { requested: "2025-11-25" } } } });
    const l = await send("ping", {}, { "mcp-protocol-version": "2099-01-01" });
    expect(l).toMatchObject({ status: 400, body: { error: { code: ERR.unsupportedVersion } } });
    expect((await send("ping", {}, { "mcp-protocol-version": "2025-06-18" })).status).toBe(200);
  });

  it("wraps modern results with resultType and server info, legacy ones bare", async () => {
    expect((await send("ping", modern())).body.result).toMatchObject({ resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": { title: "Lookout" } } });
    expect((await send("ping")).body.result).toEqual({});
  });
});

describe("handleMcp tools (#2936)", () => {
  it("lists only what the token and account allow", async () => {
    const names = async (c: McpCtx) => (await send("tools/list", undefined, {}, c)).body.result.tools.map((t: { name: string }) => t.name);
    expect(await names(ctx)).toEqual(["read_one", "change_one", "drop_one"]);
    expect(await names({ ...ctx, autoApply: true })).toEqual(["read_one", "change_one", "drop_one", "draft_one"]);
    expect(await names({ ...ctx, scope: "read", autoApply: true })).toEqual(["read_one"]);
    expect(toolsFor(TOOLS, ctx).map((t) => t.name)).not.toContain("draft_one");
  });

  it("gives -32602 for an unknown tool, and for an auto-apply tool without auto-apply", async () => {
    run.mockClear();
    for (const name of ["nope", "draft_one"]) {
      const body = await callTool(name, {});
      expect(body.error).toMatchObject({ code: ERR.invalidParams, message: `Unknown tool: ${name}` });
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("names the bad field and doesn't run the tool", async () => {
    run.mockClear();
    expect((await callTool("read_one", { id: "x" })).result).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^id: /) }] });
    expect((await callTool("read_one")).result).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^id: /) }] });
    expect(run).not.toHaveBeenCalled();
  });

  it("returns structured content only for an object result", async () => {
    run.mockResolvedValueOnce({ total: 2 });
    const obj = (await callTool("read_one", { id: "abc" })).result;
    expect(obj).toEqual({ content: [{ type: "text", text: JSON.stringify({ total: 2 }, null, 2) }], structuredContent: { total: 2 }, isError: false });
    expect(run).toHaveBeenLastCalledWith({ id: "abc" }, ctx);
    for (const out of [[1, 2], "done", null]) {
      run.mockResolvedValueOnce(out);
      const r = (await callTool("read_one", { id: "abc" })).result;
      expect(r).not.toHaveProperty("structuredContent");
      expect(r.content[0].text).toBe(JSON.stringify(out, null, 2));
    }
  });

  it("passes the board's own errors on and hides anything else", async () => {
    const errs = vi.spyOn(console, "error").mockImplementation(() => {});
    const budget = Object.assign(new Error("Today's AI budget is used up."), { name: "BudgetError" });
    for (const [thrown, text] of [
      [new HttpError(409, "A search is already running."), "A search is already running."],
      [budget, "Today's AI budget is used up."],
      [new Error("connection refused at 10.0.0.5"), "Something went wrong. Try again in a minute."],
    ] as const) {
      run.mockRejectedValueOnce(thrown);
      expect((await callTool("change_one", {})).result).toEqual({ content: [{ type: "text", text }], isError: true });
    }
    expect(errs).toHaveBeenCalledTimes(1);
    errs.mockRestore();
  });
});

describe("describeTool (#2936)", () => {
  it("marks read tools read-only and idempotent, and write tools neither destructive nor idempotent unless set", () => {
    const [read, change, drop] = TOOLS.map(describeTool);
    expect(read.annotations).toEqual({ title: "Read one", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    expect(change.annotations).toEqual({ title: "Change one", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
    expect(drop.annotations).toMatchObject({ destructiveHint: true, idempotentHint: true });
  });

  it("gives a draft-7 schema without the $schema key", () => {
    const { inputSchema } = describeTool(TOOLS[0]);
    expect(inputSchema).not.toHaveProperty("$schema");
    expect(inputSchema).toMatchObject({ type: "object", properties: { id: { type: "string", minLength: 3 } }, required: ["id"] });
  });
});
