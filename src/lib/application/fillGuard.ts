import "server-only";
import http from "node:http";
import net, { isIP, type LookupFunction } from "node:net";
import { isPublicIp, safeLookup } from "@/lib/ai/fetchPage";

/**
 * The fill worker's browser goes only where the posting fetcher may go (#2891). fetchPage refuses private addresses,
 * odd ports and links with credentials, and checks every redirect; Chromium does none of that on its own. So the fill
 * browser runs behind this proxy on 127.0.0.1: every request (the apply page, its redirects, scripts, frames, form
 * posts, sockets) asks the proxy to connect, and the proxy resolves the host with safeLookup and connects to the
 * address it checked. Chromium never resolves a name itself, so a host that answers public for the check and private
 * a moment later (DNS rebinding) can't slip past. Playwright adds "<-loopback>" to the bypass list, so localhost goes
 * through the proxy too and is refused like any private address.
 */

const PORTS = new Set([80, 443]);

/** Node skips the lookup for an IP literal, so a literal is checked here (#2891). */
const literalBlocked = (host: string) => isIP(host) !== 0 && !isPublicIp(host);

/** Why the browser may not open this address, or null when it may. The same rules fetchPage applies to each hop. */
export function urlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "The application link isn't a valid address";
  }
  if (!/^https?:$/.test(u.protocol)) return "Only http and https links are supported";
  if (u.port && u.port !== "80" && u.port !== "443") return "That port isn't allowed";
  if (u.username || u.password) return "Links with credentials aren't allowed";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicIp(host)) return "That address isn't allowed";
  return null;
}

/** host and port of a CONNECT target ("example.com:443", "[2001:db8::1]:443"), or null. */
export function connectTarget(target: string): { host: string; port: number } | null {
  const m = target.match(/^(?:\[([^\]]+)\]|([^:\[\]]+)):(\d{1,5})$/);
  if (!m) return null;
  const port = Number(m[3]);
  return port > 0 && port < 65536 ? { host: m[1] ?? m[2], port } : null;
}

export type FillGuard = {
  /** The proxy address for chromium.launch({ proxy: { server } }). */
  server: string;
  /** Hosts the proxy refused, in the order it refused them, each once. */
  blocked: string[];
  close: () => Promise<void>;
};

type Opts = { lookup?: LookupFunction; ports?: Set<number> };

/** Start the proxy on a free loopback port. lookup and ports are for tests; the worker uses the defaults. */
export async function startFillGuard(opts: Opts = {}): Promise<FillGuard> {
  const lookup = opts.lookup ?? safeLookup;
  const ports = opts.ports ?? PORTS;
  const blocked: string[] = [];
  const refuse = (host: string) => void (blocked.includes(host) || blocked.push(host));
  const sockets = new Set<net.Socket>();

  const server = http.createServer((req, res) => {
    // Plain http goes to the proxy as an absolute URL.
    let u: URL;
    try {
      u = new URL(req.url ?? "");
    } catch {
      res.writeHead(400).end();
      return;
    }
    const port = Number(u.port || 80);
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (u.protocol !== "http:" || !ports.has(port) || u.username || u.password || literalBlocked(host)) {
      refuse(literalBlocked(host) ? host : u.host);
      res.writeHead(403).end();
      return;
    }
    const headers = { ...req.headers };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];
    const up = http.request({ host, port, path: u.pathname + u.search, method: req.method, headers, lookup, agent: false }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on("error", (e) => {
      if (/Blocked address/.test(e.message)) refuse(u.hostname);
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(up);
  });

  server.on("connect", (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    sockets.add(client);
    client.on("close", () => sockets.delete(client));
    client.on("error", () => {});
    const t = connectTarget(req.url ?? "");
    if (!t || !ports.has(t.port) || literalBlocked(t.host)) {
      refuse(t && literalBlocked(t.host) ? t.host : (req.url ?? ""));
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const up = net.connect({ host: t.host, port: t.port, lookup });
    sockets.add(up);
    up.on("close", () => sockets.delete(up));
    up.once("connect", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) up.write(head);
      up.pipe(client);
      client.pipe(up);
    });
    up.on("error", (e) => {
      if (/Blocked address/.test(e.message)) refuse(t.host);
      if (client.writable) client.end(`HTTP/1.1 ${/Blocked address/.test(e.message) ? "403 Forbidden" : "502 Bad Gateway"}\r\n\r\n`);
      client.destroy();
    });
    client.on("close", () => up.destroy());
  });

  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => ok());
  });
  const { port } = server.address() as net.AddressInfo;
  return {
    server: `http://127.0.0.1:${port}`,
    blocked,
    close: () =>
      new Promise<void>((ok) => {
        for (const s of sockets) s.destroy();
        server.close(() => ok());
        server.closeAllConnections?.();
      }),
  };
}
