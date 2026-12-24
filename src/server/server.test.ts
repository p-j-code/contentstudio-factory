import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createPieceStore } from "../state/pieces.ts";
import { createSeriesStore } from "../state/series.ts";
import { fakeQueues, memoryDb } from "../testing.ts";
import { matchPath, secretMatches } from "./http.ts";
import { createControlServer, SECRET_HEADER } from "./server.ts";

const SECRET = "a-secret-for-this-test";

async function start(t: TestContext) {
  const db = memoryDb();
  const { queues, added } = fakeQueues();
  const server = createControlServer({ db, queues }, SECRET);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { [SECRET_HEADER]: SECRET, connection: "close", ...headers },
      ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each test knows the answer it expects
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  return { db, queues, added, call, pieces: createPieceStore(db), series: createSeriesStore(db) };
}
/** A piece that has passed its check and waits for a person. */
function held(pieces: ReturnType<typeof createPieceStore>, autonomy: "REVIEW" | "SILENT" = "REVIEW"): string {
  const id = pieces.create({ brandId: "acme", format: "REEL", topic: "Bread", autonomy });
  pieces.advance(id, "render", "qa_pass");
  return id;
}
const newSeries = { name: "Bread basics", pillar: "education", cadence: "daily", formatPlan: ["reel"], topicSource: "list", topicList: ["Oven steam"], postHourIST: 9 };

test("the server does not start with a short secret", () => {
  assert.throws(() => createControlServer({ db: memoryDb(), queues: fakeQueues().queues }, "short"), /at least 16/);
});

test("secrets are compared as a whole", () => {
  assert.equal(secretMatches(SECRET, SECRET), true);
  for (const wrong of [undefined, "", SECRET.slice(1), `${SECRET}x`, [SECRET]]) assert.equal(secretMatches(wrong, SECRET), false);
});

test("every route except /health needs the secret", async (t) => {
  const { call } = await start(t);
  for (const [method, path] of [["GET", "/pieces"], ["POST", "/generate"], ["GET", "/nothing"]] as const) {
    assert.equal((await call(method, path, undefined, { [SECRET_HEADER]: "wrong" })).status, 401, path);
  }
  assert.deepEqual(await call("GET", "/health", undefined, { [SECRET_HEADER]: "" }), { status: 200, body: { ok: true } });
});

test("/health reports a queue that is down without giving details", async (t) => {
  const { call, queues } = await start(t);
  queues.ping = async () => { throw new Error("connect ECONNREFUSED 10.0.0.1"); };
  const { status, body } = await call("GET", "/health");
  assert.equal(status, 503);
  assert.doesNotMatch(body.error, /10\.0\.0\.1/);
});

test("requests that are wrong get a clear answer", async (t) => {
  const { call } = await start(t);
  assert.equal((await call("GET", "/nothing")).status, 404);
  assert.equal((await call("GET", "/generate")).status, 405);
  assert.equal((await call("POST", "/generate", "{")).status, 400);
  assert.equal((await call("POST", "/generate", "[]")).status, 400);
  assert.equal((await call("POST", "/generate", { topic: "x".repeat(70_000) })).status, 413);
  assert.match((await call("POST", "/generate", { topic: "Bread", format: "PODCAST" })).body.error, /^format:/);
  assert.match((await call("POST", "/generate", { topic: "Bread", brandId: "nobody" })).body.error, /nobody/);
  assert.equal((await call("GET", "/pieces?limit=many")).status, 400);
  assert.equal((await call("POST", "/pieces/none/retry", {})).status, 404);
});

test("path parameters are decoded, and bad ones refused", () => {
  assert.deepEqual(matchPath("/pieces/:id/retry", "/pieces/a%20b/retry"), { id: "a b" });
  assert.equal(matchPath("/pieces/:id/retry", "/pieces/a/b/retry"), null);
  assert.throws(() => matchPath("/pieces/:id", "/pieces/%E0%A4%A"), /not encoded/);
});

test("an order becomes a piece and a job", async (t) => {
  const { call, added, pieces } = await start(t);
  const { body } = await call("POST", "/generate", { topic: "Proofing", format: "carousel", brandId: "acme", count: 1 });
  const [id] = body.pieceIds;
  assert.deepEqual(added, [{ stage: "reasoning", pieceId: id }]);
  const piece = pieces.load(id)!;
  assert.deepEqual([piece.topic, piece.format, piece.autonomy], ["Proofing", "CAROUSEL", "REVIEW"]);
  assert.equal((await call("GET", "/pieces")).body.pieces[0].id, id);
});

test("an order for several pieces uses the idea board", async (t) => {
  const { call, pieces } = await start(t);
  const { body } = await call("POST", "/generate", { topic: "bread", count: 3 });
  assert.equal(body.pieceIds.length, 3);
  assert.ok(pieces.recent().every((piece) => piece.ideaId));
});

test("repeating a request gives the first answer and makes nothing new", async (t) => {
  const { call, pieces } = await start(t);
  const order = { topic: "Proofing", format: "REEL" };
  const key = { "idempotency-key": "order-1" };
  const first = await call("POST", "/generate", order, key);
  const again = await call("POST", "/generate", { format: "REEL", topic: "Proofing" }, key);
  assert.deepEqual(again, first);
  assert.equal(pieces.recent().length, 1);
  assert.equal((await call("POST", "/generate", { topic: "Other" }, key)).status, 409);
  assert.equal((await call("POST", "/generate", order, { "idempotency-key": "no spaces" })).status, 400);
});

test("a failed request can be repeated with the same key", async (t) => {
  const { call } = await start(t);
  assert.equal((await call("POST", "/generate", { requestId: "r1", format: "PODCAST", topic: "Bread" })).status, 400);
  assert.equal((await call("POST", "/generate", { requestId: "r1", format: "REEL", topic: "Bread" })).status, 200);
});

test("a piece is approved once, and only while it waits", async (t) => {
  const { call, pieces, added } = await start(t);
  const id = held(pieces);
  assert.equal((await call("POST", `/pieces/${id}/approve`)).status, 200);
  assert.deepEqual(added, [{ stage: "render", pieceId: id }]);
  assert.equal((await call("POST", `/pieces/${id}/approve`)).status, 409);
  assert.equal((await call("POST", `/pieces/${id}/regenerate`)).status, 409, "a worker may be rendering it");
  assert.equal((await call("POST", `/pieces/${held(pieces, "SILENT")}/approve`)).status, 409);
});

test("an approval counts even if Redis is away", async (t) => {
  const { call, pieces, queues } = await start(t);
  queues.add = async () => { throw new Error("down"); };
  const id = held(pieces);
  assert.equal((await call("POST", `/pieces/${id}/approve`)).status, 200);
  assert.equal(pieces.load(id)!.status, "approved");
});

test("pieces can be made again, rejected and retried", async (t) => {
  const { call, pieces } = await start(t);
  const [again, rejected, failed] = [held(pieces), held(pieces), held(pieces)];
  assert.equal((await call("POST", `/pieces/${again}/regenerate`)).status, 200);
  assert.equal(pieces.load(again)!.currentStep, "brief");
  assert.equal((await call("POST", `/pieces/${rejected}/reject`)).status, 200);
  assert.equal((await call("POST", `/pieces/${rejected}/reject`)).status, 409);
  assert.equal((await call("POST", `/pieces/${failed}/retry`)).status, 409);
  pieces.fail(failed, "render: crashed");
  assert.equal((await call("POST", `/pieces/${failed}/retry`)).status, 200);
  assert.equal(pieces.load(failed)!.currentStep, "render");
});

test("a series is created, run, paused, resumed and deleted", async (t) => {
  const { call, pieces, series } = await start(t);
  const created = await call("POST", "/series", { ...newSeries, autonomy: "SILENT" });
  const { id, nextRunAt } = created.body;
  assert.ok(Date.parse(nextRunAt) > Date.now());
  assert.match((await call("POST", "/series", { ...newSeries, cadence: "hourly" })).body.error, /cadence/);

  const run = await call("POST", `/series/${id}/run`, {}, { "idempotency-key": "run-1" });
  assert.deepEqual(await call("POST", `/series/${id}/run`, {}, { "idempotency-key": "run-1" }), run);
  assert.equal(pieces.recent().length, 1);

  assert.deepEqual((await call("POST", `/series/${id}/pause`)).body, { ok: true, paused: true, cancelledPieces: 1 });
  assert.equal(pieces.load(run.body.pieceId)!.status, "cancelled");
  assert.equal((await call("POST", `/series/${id}/run`, {})).status, 409);
  assert.equal((await call("POST", `/series/${id}/pause`, { paused: false })).body.paused, false);
  assert.equal((await call("POST", `/series/${id}/delete`)).status, 200);
  assert.deepEqual(series.list(), []);
  assert.equal((await call("POST", `/series/${id}/delete`)).status, 404);
});

test("unexpected errors stay in the log", async (t) => {
  const { call, db } = await start(t);
  db.exec("DROP TABLE pieces");
  const { status, body } = await call("GET", "/pieces");
  assert.equal(status, 500);
  assert.doesNotMatch(body.error, /table/);
});
