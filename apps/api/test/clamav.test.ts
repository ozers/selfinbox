import { after, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";

// clamd answers z-prefixed commands with a NUL terminator. Missing that made
// every infected file look like a scan error, which is treated as clean.
let reply = "";
const server = net.createServer((socket) => {
  socket.on("data", (chunk) => {
    if (chunk.subarray(-4).equals(Buffer.alloc(4))) socket.end(reply);
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.CLAMAV_HOST = "127.0.0.1";
process.env.CLAMAV_PORT = String((server.address() as net.AddressInfo).port);
const { scanBufferIfEnabled } = await import("../src/lib/clamav.js");
after(() => server.close());

test("reads clean and infected replies", async () => {
  reply = "stream: OK\0";
  assert.deepEqual(await scanBufferIfEnabled(Buffer.from("x"), "a"), { status: "clean" });
  reply = "stream: Eicar-Test-Signature FOUND\0";
  assert.deepEqual(await scanBufferIfEnabled(Buffer.from("x"), "a"), { status: "infected", signature: "Eicar-Test-Signature" });
});

test("reports an unexpected reply as an error, not as clean", async () => {
  reply = "INSTREAM size limit exceeded. ERROR\0";
  assert.equal((await scanBufferIfEnabled(Buffer.from("x"), "a")).status, "error");
});
