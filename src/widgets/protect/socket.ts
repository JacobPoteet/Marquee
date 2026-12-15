import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";

// A small WebSocket client: enough to read text messages from a UniFi
// console. Node's own WebSocket cannot both send an API key header and accept
// the console's self-signed certificate, and a library would be a new
// dependency for one socket. It reads text frames, answers pings, pings the
// other end once a minute so a proxy keeps the line open, and reports why it
// closed.

export type SocketOptions = {
  headers: Record<string, string>;
  rejectUnauthorized: boolean;
  signal: AbortSignal;
  onOpen?: () => void;
  onMessage: (text: string) => void;
  onClose: (reason: string) => void;
};

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const PING_MS = 60_000;
// A message bigger than this is not one Protect sends; the line is dropped.
const MAX_MESSAGE = 4 * 1024 * 1024;

export function openSocket(url: URL, options: SocketOptions): void {
  const key = randomBytes(16).toString("base64");
  const secure = url.protocol === "https:" || url.protocol === "wss:";
  let closed = false;
  const close = (reason: string) => {
    if (closed) return;
    closed = true;
    options.onClose(reason);
  };
  if (options.signal.aborted) return close("Stopped");

  const request = (secure ? https : http).request({
    host: url.hostname,
    port: url.port || (secure ? 443 : 80),
    path: url.pathname + url.search,
    method: "GET",
    headers: {
      ...options.headers,
      connection: "Upgrade",
      upgrade: "websocket",
      "sec-websocket-key": key,
      "sec-websocket-version": "13",
    },
    ...(secure && { rejectUnauthorized: options.rejectUnauthorized, servername: url.hostname }),
    signal: options.signal,
  });

  request.on("response", (response) => {
    response.resume();
    close(`Answered ${response.statusCode}`);
  });
  request.on("error", (error) => close(options.signal.aborted ? "Stopped" : error.message || "The connection failed"));
  request.on("upgrade", (response, socket, head) => {
    const accept = createHash("sha1").update(key + GUID).digest("base64");
    if (response.headers["sec-websocket-accept"] !== accept) {
      socket.destroy();
      return close("The console answered with something other than a WebSocket");
    }
    run(socket, head, options, close);
  });
  request.end();
}

function run(socket: Duplex, head: Buffer, options: SocketOptions, close: (reason: string) => void): void {
  let buffer = head;
  let parts: Buffer[] = [];
  let partsSize = 0;
  const ping = setInterval(() => socket.write(frame(0x9, Buffer.alloc(0))), PING_MS);
  ping.unref?.();

  const stop = () => {
    clearInterval(ping);
    options.signal.removeEventListener("abort", abort);
  };
  const abort = () => {
    stop();
    socket.end(frame(0x8, Buffer.from([0x03, 0xe8])));
    socket.destroy();
    close("Stopped");
  };
  options.signal.addEventListener("abort", abort, { once: true });
  socket.on("close", () => {
    stop();
    close("The console closed the connection");
  });
  socket.on("error", () => socket.destroy());
  socket.on("data", (chunk: Buffer) => {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    read();
  });
  options.onOpen?.();
  read();

  function read() {
    for (;;) {
      if (buffer.length < 2) return;
      const fin = (buffer[0]! & 0x80) !== 0;
      const opcode = buffer[0]! & 0x0f;
      const masked = (buffer[1]! & 0x80) !== 0;
      let length = buffer[1]! & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return drop("The console sent a message too big to read");
        length = Number(big);
        offset = 10;
      }
      if (length > MAX_MESSAGE) return drop("The console sent a message too big to read");
      const maskAt = offset;
      if (masked) offset += 4;
      if (buffer.length < offset + length) return;
      let payload = buffer.subarray(offset, offset + length);
      if (masked) {
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i]! ^= buffer[maskAt + (i % 4)]!;
      }
      buffer = buffer.subarray(offset + length);

      if (opcode === 0x8) {
        socket.end(frame(0x8, payload.subarray(0, 2)));
        return;
      }
      if (opcode === 0x9) {
        socket.write(frame(0xa, payload));
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        if (opcode !== 0x0) {
          parts = [];
          partsSize = 0;
        }
        parts.push(Buffer.from(payload));
        partsSize += payload.length;
        if (partsSize > MAX_MESSAGE) return drop("The console sent a message too big to read");
        if (fin) {
          const text = Buffer.concat(parts).toString("utf8");
          parts = [];
          partsSize = 0;
          options.onMessage(text);
        }
      }
    }
  }

  function drop(reason: string) {
    stop();
    socket.destroy();
    close(reason);
  }
}

// A frame from the client, which the protocol says must be masked.
function frame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4);
  const length = payload.length;
  const head = length < 126 ? Buffer.alloc(2) : Buffer.alloc(4);
  head[0] = 0x80 | opcode;
  if (length < 126) head[1] = 0x80 | length;
  else {
    head[1] = 0x80 | 126;
    head.writeUInt16BE(length, 2);
  }
  const body = Buffer.from(payload);
  for (let i = 0; i < body.length; i++) body[i]! ^= mask[i % 4]!;
  return Buffer.concat([head, mask, body]);
}
