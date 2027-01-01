import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/app.js";

let server: Server;
let base: string;

before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

after(() => {
  server.close();
});

describe("demo-api", () => {
  it("reports health", async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "ok" });
  });

  it("sets security headers and hides the framework", async () => {
    const res = await fetch(`${base}/healthz`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  it("greets a valid name", async () => {
    const res = await fetch(`${base}/api/greet?name=Ada`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { message: "Hello, Ada" });
  });

  it("rejects markup in the name instead of reflecting it", async () => {
    const res = await fetch(`${base}/api/greet?name=${encodeURIComponent("<script>alert(1)</script>")}`);
    assert.equal(res.status, 400);
    assert.doesNotMatch(await res.text(), /<script>/);
  });

  it("rejects repeated query parameters (array pollution)", async () => {
    const res = await fetch(`${base}/api/greet?name=a&name=b`);
    assert.equal(res.status, 400);
  });

  it("creates and lists notes", async () => {
    const created = await fetch(`${base}/api/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "  pin your actions  " }),
    });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { id: 1, text: "pin your actions" });

    const list = await fetch(`${base}/api/notes`);
    assert.deepEqual(await list.json(), { notes: [{ id: 1, text: "pin your actions" }] });
  });

  it("rejects oversized and non-string notes", async () => {
    for (const body of [{ text: "x".repeat(281) }, { text: 42 }, {}]) {
      const res = await fetch(`${base}/api/notes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 400);
    }
  });

  it("returns a generic error for malformed JSON without a stack trace", async () => {
    const res = await fetch(`${base}/api/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.doesNotMatch(text, /at .*\.js/);
    assert.deepEqual(JSON.parse(text), { error: "bad request" });
  });

  it("returns JSON 404 for unknown routes", async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "not found" });
  });
});
