import http from "node:http";
import net, { type LookupFunction } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { connectTarget, startFillGuard, urlProblem, type FillGuard } from "./fillGuard";

describe("urlProblem (#2891)", () => {
  it("lets a public https or http page through", () => {
    expect(urlProblem("https://jobs.example.com/apply/123")).toBeNull();
    expect(urlProblem("http://example.com:80/x")).toBeNull();
    expect(urlProblem("https://93.184.216.34/x")).toBeNull();
  });

  it("refuses what fetchPage refuses", () => {
    expect(urlProblem("file:///etc/passwd")).toMatch(/http and https/);
    expect(urlProblem("javascript:alert(1)")).toMatch(/http and https/);
    expect(urlProblem("https://example.com:3400/")).toMatch(/port/);
    expect(urlProblem("https://user:pw@example.com/")).toMatch(/credentials/);
    expect(urlProblem("http://127.0.0.1/")).toMatch(/address/);
    expect(urlProblem("http://172.17.0.1/")).toMatch(/address/);
    expect(urlProblem("http://169.254.169.254/latest/meta-data")).toMatch(/address/);
    expect(urlProblem("http://[::1]/")).toMatch(/address/);
    expect(urlProblem("http://[::ffff:127.0.0.1]/")).toMatch(/address/);
    expect(urlProblem("not a url")).toMatch(/valid/);
  });
});

describe("connectTarget", () => {
  it("reads host and port", () => {
    expect(connectTarget("example.com:443")).toEqual({ host: "example.com", port: 443 });
    expect(connectTarget("[2001:db8::1]:443")).toEqual({ host: "2001:db8::1", port: 443 });
  });
  it("refuses anything else", () => {
    expect(connectTarget("example.com")).toBeNull();
    expect(connectTarget("example.com:0")).toBeNull();
    expect(connectTarget("example.com:70000")).toBeNull();
    expect(connectTarget("a:b:443")).toBeNull();
  });
});

/** A raw CONNECT through the proxy: the status line it answers. */
function connect(proxy: string, target: string): Promise<{ status: string; socket: net.Socket }> {
  const { port } = new URL(proxy);
  return new Promise((ok, fail) => {
    const s = net.connect(Number(port), "127.0.0.1", () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    s.once("data", (d) => ok({ status: d.toString().split("\r\n")[0], socket: s }));
    s.once("error", fail);
  });
}

/** A plain-http proxy request: status and body. */
function proxied(proxy: string, url: string): Promise<{ status: number; body: string }> {
  const p = new URL(proxy);
  return new Promise((ok, fail) => {
    const r = http.request({ host: "127.0.0.1", port: Number(p.port), path: url, headers: { host: new URL(url).host } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => ok({ status: res.statusCode ?? 0, body }));
    });
    r.on("error", fail);
    r.end();
  });
}

// Lets every name resolve to loopback, so a local server stands in for a public site.
const anyLookup: LookupFunction = (_h, options, cb) => {
  if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address: "127.0.0.1", family: 4 }]);
  cb(null, "127.0.0.1", 4);
};

describe("startFillGuard (#2891)", () => {
  let guard: FillGuard | undefined;
  let site: http.Server | undefined;
  afterEach(async () => {
    await guard?.close();
    await new Promise<void>((ok) => (site ? site.close(() => ok()) : ok()));
    guard = site = undefined;
  });

  it("refuses a CONNECT to loopback, a private address or localhost", async () => {
    guard = await startFillGuard();
    for (const target of ["127.0.0.1:443", "10.0.0.5:443", "[::1]:443", "localhost:443"]) {
      const { status, socket } = await connect(guard.server, target);
      socket.destroy();
      expect(status, target).toMatch(/403/);
    }
    expect(guard.blocked).toEqual(["127.0.0.1", "10.0.0.5", "::1", "localhost"]);
  });

  it("refuses a CONNECT to a port other than 80 or 443", async () => {
    guard = await startFillGuard({ lookup: anyLookup });
    const { status, socket } = await connect(guard.server, "example.com:3400");
    socket.destroy();
    expect(status).toMatch(/403/);
    expect(guard.blocked).toEqual(["example.com:3400"]);
  });

  it("refuses a plain-http request to a private address or another port", async () => {
    guard = await startFillGuard();
    expect((await proxied(guard.server, "http://127.0.0.1/admin")).status).toBe(403);
    expect((await proxied(guard.server, "http://localhost/admin")).status).toBe(502);
    expect((await proxied(guard.server, "http://example.com:3200/")).status).toBe(403);
    expect(guard.blocked).toEqual(["127.0.0.1", "localhost", "example.com:3200"]);
  });

  it("tunnels a CONNECT to an allowed address", async () => {
    const echo = net.createServer((s) => s.pipe(s));
    await new Promise<void>((ok) => echo.listen(0, "127.0.0.1", () => ok()));
    const port = (echo.address() as net.AddressInfo).port;
    guard = await startFillGuard({ lookup: anyLookup, ports: new Set([port]) });
    const { status, socket } = await connect(guard.server, `jobs.example.com:${port}`);
    expect(status).toMatch(/200/);
    const back = new Promise<string>((ok) => socket.once("data", (d) => ok(d.toString())));
    socket.write("hello");
    expect(await back).toBe("hello");
    socket.destroy();
    echo.close();
    expect(guard.blocked).toEqual([]);
  });

  it("forwards a plain-http request to an allowed address", async () => {
    site = http.createServer((req, res) => res.end(`saw ${req.url} ${req.headers["proxy-connection"] ?? "-"}`));
    await new Promise<void>((ok) => site!.listen(0, "127.0.0.1", () => ok()));
    const port = (site.address() as net.AddressInfo).port;
    guard = await startFillGuard({ lookup: anyLookup, ports: new Set([port]) });
    const r = await proxied(guard.server, `http://jobs.example.com:${port}/apply?x=1`);
    expect(r).toEqual({ status: 200, body: "saw /apply?x=1 -" });
  });
});
