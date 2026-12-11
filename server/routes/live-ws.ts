// A small WebSocket (RFC 6455) implementation for the Live proxy, so the project needs no `ws` dependency.
// Server side: acceptWs(req, socket, head) from an http "upgrade" event. Client side: connectWs(url, headers),
// over a CONNECT tunnel when HTTPS_PROXY is set (as server/f13.ts does), else direct; ws:// works too (mock tests).
// Supports text and binary messages, fragmentation, ping/pong, close codes, 7/16/64-bit lengths, client masking.
// Owned by the Voice assistant subchat.
import { createHash, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import http from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";
import tls from "node:tls";
import { envInt } from "../provider.ts";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 32 * 1024 * 1024;

export const acceptKey = (key: string) => createHash("sha1").update(key + GUID).digest("base64");

/** Encode one frame. `mask` is required from clients, forbidden from servers. */
export function encodeFrame(opcode: number, payload: Buffer, mask: boolean, fin = true): Buffer {
  const len = payload.length;
  const head: number[] = [(fin ? 0x80 : 0) | opcode];
  let ext = Buffer.alloc(0);
  if (len < 126) head.push((mask ? 0x80 : 0) | len);
  else if (len < 65536) { head.push((mask ? 0x80 : 0) | 126); ext = Buffer.alloc(2); ext.writeUInt16BE(len); }
  else { head.push((mask ? 0x80 : 0) | 127); ext = Buffer.alloc(8); ext.writeBigUInt64BE(BigInt(len)); }
  if (!mask) return Buffer.concat([Buffer.from(head), ext, payload]);
  const key = randomBytes(4);
  const body = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) body[i] = payload[i] ^ key[i & 3];
  return Buffer.concat([Buffer.from(head), ext, key, body]);
}

export interface Frame { fin: boolean; opcode: number; payload: Buffer }

/** Parse as many whole frames as `buf` holds. Returns them and the unconsumed rest. Throws on a protocol error. */
export function decodeFrames(buf: Buffer): { frames: Frame[]; rest: Buffer } {
  const frames: Frame[] = [];
  let off = 0;
  while (buf.length - off >= 2) {
    const b0 = buf[off], b1 = buf[off + 1];
    let len = b1 & 0x7f, p = off + 2;
    if (len === 126) { if (buf.length - p < 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) {
      if (buf.length - p < 8) break;
      const big = buf.readBigUInt64BE(p);
      if (big > BigInt(MAX_MESSAGE)) throw new Error("frame too large");
      len = Number(big); p += 8;
    }
    const masked = (b1 & 0x80) !== 0;
    if (masked && buf.length - p < 4) break;
    const key = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (buf.length - p < len) break;
    let payload = buf.subarray(p, p + len);
    if (key) { const out = Buffer.allocUnsafe(len); for (let i = 0; i < len; i++) out[i] = payload[i] ^ key[i & 3]; payload = out; }
    else payload = Buffer.from(payload);
    frames.push({ fin: (b0 & 0x80) !== 0, opcode: b0 & 0x0f, payload });
    off = p + len;
  }
  return { frames, rest: buf.subarray(off) };
}

/**
 * One open WebSocket. Events: "message" (data: Buffer, isText: boolean), "close" (code, reason), "error" (Error).
 * send(string) sends text, send(Buffer) binary.
 */
export class WsConn extends EventEmitter {
  private buf: Buffer = Buffer.alloc(0);
  private parts: Buffer[] = [];
  private partsBytes = 0;
  private partOp = 0;
  private closed = false;
  constructor(private sock: Duplex, private isClient: boolean, head?: Buffer) {
    super();
    sock.on("data", (d: Buffer) => this.onData(d));
    sock.on("close", () => this.finish(1006, "connection lost"));
    // Socket errors end the connection; they are only re-emitted when someone listens (never crash the server).
    sock.on("error", (e) => { if (this.listenerCount("error")) this.emit("error", e); this.finish(1006, e.message); });
    if (head?.length) queueMicrotask(() => this.onData(head));
  }
  get isOpen() { return !this.closed; }
  private write(b: Buffer) {
    if (this.sock.writable && !this.sock.writableEnded) {
      if (this.sock.writableLength + b.length > envInt("LIVE_MAX_WRITE_BUFFER_BYTES", 2_097_152, 1024, 33_554_432)) {
        this.sock.destroy(); this.finish(1009, "write buffer full"); return;
      }
      this.sock.write(b);
    }
  }
  send(data: string | Buffer | Uint8Array) {
    if (this.closed) return;
    const text = typeof data === "string";
    this.write(encodeFrame(text ? 1 : 2, text ? Buffer.from(data) : Buffer.from(data as Uint8Array), this.isClient));
  }
  sendJson(o: unknown) { this.send(JSON.stringify(o)); }
  close(code = 1000, reason = "") {
    if (this.closed) return;
    const r = Buffer.from(reason.slice(0, 120));
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code); r.copy(p, 2);
    this.write(encodeFrame(8, p, this.isClient));
    this.finish(code, reason);
    setTimeout(() => this.sock.destroy(), 200).unref?.();
  }
  private finish(code: number, reason: string) {
    if (this.closed) return;
    this.closed = true;
    this.buf = Buffer.alloc(0); this.parts = []; this.partsBytes = 0;
    this.emit("close", code, reason);
    this.sock.end();
  }
  private onData(d: Buffer) {
    if (this.closed) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    if (this.buf.length > MAX_MESSAGE + 14) { this.close(1009, "receive buffer full"); return; }
    let frames: Frame[];
    try { ({ frames, rest: this.buf } = decodeFrames(this.buf)); } catch (e) { this.close(1009, (e as Error).message); return; }
    for (const f of frames) {
      if (f.opcode === 8) {
        const code = f.payload.length >= 2 ? f.payload.readUInt16BE(0) : 1005;
        const reason = f.payload.subarray(2).toString();
        this.write(encodeFrame(8, f.payload.subarray(0, 2), this.isClient));
        this.finish(code, reason);
        return;
      }
      if (f.opcode === 9) { this.write(encodeFrame(10, f.payload, this.isClient)); continue; }
      if (f.opcode === 10) continue;
      if (f.opcode === 1 || f.opcode === 2) { this.parts = [f.payload]; this.partsBytes = f.payload.length; this.partOp = f.opcode; }
      else if (f.opcode === 0) { this.parts.push(f.payload); this.partsBytes += f.payload.length; }
      else continue;
      if (this.partsBytes > MAX_MESSAGE || this.parts.length > envInt("LIVE_MAX_FRAGMENTS", 1024, 1, 100_000)) { this.close(1009, "message too large"); return; }
      if (f.fin) {
        const data = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts);
        this.parts = [];
        this.partsBytes = 0;
        this.emit("message", data, this.partOp === 1);
      }
    }
  }
}

/** Accept a browser WebSocket from an http "upgrade" event. Returns null (and answers 400) if it isn't one. */
export function acceptWs(req: http.IncomingMessage, socket: Duplex, head: Buffer): WsConn | null {
  socket.on("error", () => {});
  const key = req.headers["sec-websocket-key"];
  if (typeof key !== "string" || String(req.headers.upgrade).toLowerCase() !== "websocket") {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return null;
  }
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
  );
  (socket as net.Socket).setNoDelay?.(true);
  return new WsConn(socket, false, head);
}

export class WsHandshakeError extends Error {
  constructor(message: string, public status: number, public body = "", public retryAfter?: string) { super(message); this.name = "WsHandshakeError"; }
}

/** Open a client WebSocket to `url` (wss:// or ws://). Rejects with WsHandshakeError on a non-101 answer. */
export function connectWs(url: string, headers: Record<string, string> = {}, timeoutMs = 5000, signal?: AbortSignal): Promise<WsConn> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const u = new URL(url);
  const secure = u.protocol === "wss:";
  const port = Number(u.port || (secure ? 443 : 80));
  const proxyUrl = secure ? process.env.HTTPS_PROXY ?? process.env.https_proxy : undefined;
  const noProxy = (process.env.NO_PROXY ?? process.env.no_proxy ?? "").split(",").map((s) => s.trim()).some((h) => h && (u.hostname === h || u.hostname.endsWith(h.replace(/^\*/, ""))));

  return new Promise<WsConn>((resolve, reject) => {
    let done = false;
    let activeSock: Duplex | null = null;
    let proxyReq: http.ClientRequest | null = null;
    const fail = (e: Error, s?: Duplex) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        (s ?? activeSock)?.destroy();
        proxyReq?.destroy();
        signal?.removeEventListener("abort", abort);
        reject(e);
      }
    };
    const timer = setTimeout(() => fail(new Error(`WebSocket handshake timed out after ${timeoutMs} ms`)), timeoutMs);
    const abort = () => fail(signal?.reason instanceof Error ? signal.reason : new Error("WebSocket aborted"));
    signal?.addEventListener("abort", abort, { once: true });

    const handshake = (sock: Duplex) => {
      activeSock = sock;
      const key = randomBytes(16).toString("base64");
      const extra = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("");
      sock.write(
        `GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${extra}\r\n`,
      );
      let buf = Buffer.alloc(0);
      const onData = (d: Buffer) => {
        buf = Buffer.concat([buf, d]);
        const end = buf.indexOf("\r\n\r\n");
        if (end < 0) return;
        sock.off("data", onData);
        const head = buf.subarray(0, end).toString();
        const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1] ?? 0);
        const accept = /sec-websocket-accept:\s*(\S+)/i.exec(head)?.[1];
        clearTimeout(timer);
        if (done) { sock.destroy(); return; }
        if (status !== 101) return fail(new WsHandshakeError(`upgrade answered ${status || "garbage"}`, status, buf.subarray(end + 4).toString().slice(0, 300), /\r\nretry-after:\s*([^\r\n]+)/i.exec(head)?.[1]), sock);
        if (accept !== acceptKey(key)) return fail(new WsHandshakeError("bad Sec-WebSocket-Accept", status), sock);
        done = true;
        signal?.removeEventListener("abort", abort);
        resolve(new WsConn(sock, true, buf.subarray(end + 4)));
      };
      sock.on("data", onData);
      sock.once("error", (e) => fail(e, sock));
    };

    if (proxyUrl && !noProxy) {
      const proxy = new URL(proxyUrl);
      const auth = proxy.username
        ? { "Proxy-Authorization": `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}` }
        : {};
      proxyReq = http.request({ host: proxy.hostname, port: Number(proxy.port || 80), method: "CONNECT", path: `${u.hostname}:${port}`, headers: { Host: `${u.hostname}:${port}`, ...auth } });
      proxyReq.once("connect", (res, raw) => {
        activeSock = raw;
        if (done) { raw.destroy(); return; }
        if (res.statusCode !== 200) return fail(new WsHandshakeError(`proxy CONNECT ${res.statusCode}`, res.statusCode ?? 0), raw);
        const s = tls.connect({ socket: raw, servername: u.hostname, ALPNProtocols: ["http/1.1"] }, () => { if (done) { s.destroy(); return; } handshake(s); });
        activeSock = s;
        s.once("error", (e) => fail(e, s));
      });
      proxyReq.once("error", (e) => fail(e));
      proxyReq.end();
    } else if (secure) {
      const s = tls.connect({ host: u.hostname, port, servername: u.hostname, ALPNProtocols: ["http/1.1"] }, () => { if (done) { s.destroy(); return; } handshake(s); });
      activeSock = s;
      s.once("error", (e) => fail(e, s));
    } else {
      const s = net.connect({ host: u.hostname, port }, () => { if (done) { s.destroy(); return; } handshake(s); });
      activeSock = s;
      s.once("error", (e) => fail(e, s));
    }
  });
}
