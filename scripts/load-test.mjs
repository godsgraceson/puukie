import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdirSync, writeFileSync } from "node:fs";

const project = process.argv[2];
assert(/^puukie-load-[a-f0-9]{16}$/.test(project), "Run bash scripts/load-test.sh");
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const compose = (...args) => docker("compose", "--env-file", "/dev/null", "-p", project,
  "-f", "compose.yaml", "-f", "compose.load.yaml", ...args);
const sql = query => JSON.parse(compose("exec", "-T", "db", "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
  "-U", "puukie", "-d", "puukie", "-c", query));
const ids = compose("ps", "-q", "load").split("\n").sort();
assert.equal(ids.length, 10);
const report = {
  project, started: new Date().toISOString(),
  docker: JSON.parse(docker("info", "--format",
    '{"engine":"{{.ServerVersion}}","arch":"{{.Architecture}}","cpus":{{.NCPU}},"memoryBytes":{{.MemTotal}}}')),
  compose: docker("compose", "version", "--short"),
  appImage: docker("inspect", "--format", "{{.Image}}", compose("ps", "-q", "app")),
  node: compose("exec", "-T", "app", "node", "-v"),
  fixtures: sql(`SELECT json_build_object(
    'postgres',current_setting('server_version'),
    'restaurants',(SELECT count(*) FROM "Restaurant" WHERE NOT archived),
    'menuItems',(SELECT count(*) FROM "MenuItem"),
    'orders',(SELECT count(*) FROM "FoodOrder"),'rides',(SELECT count(*) FROM "RideRequest"))`),
  phases: []
};
assert.equal(report.fixtures.orders + report.fixtures.rides, 0);
const dir = "output/load-testing/" + project;
mkdirSync(dir, { recursive: true });
const clients = ids.map(id => {
  const proc = spawn("docker", ["exec", "-i", id, "node", "/load-client.mjs"],
    { stdio: ["pipe", "pipe", "inherit"] });
  return { proc, replies: createInterface({ input: proc.stdout })[Symbol.asyncIterator]() };
});

const round = value => Math.round(value * 100) / 100;
function stats(samples) {
  const times = samples.map(s => s[3]).sort((a,b) => a - b);
  const ms = p => round(times[Math.ceil(times.length * p) - 1] / 1000);
  const statuses = {};
  for (const [, code] of samples) statuses[code] = (statuses[code] || 0) + 1;
  return { requests: samples.length, failures: samples.filter(s => !s[2]).length,
    statuses, p50ms: ms(.50), p95ms: ms(.95), p99ms: ms(.99) };
}

async function phase(phase, count, lanes) {
  async function runClient({ proc, replies }, index) {
    proc.stdin.write(JSON.stringify({ phase, index, count, lanes }) + "\n");
    const reply = await replies.next();
    assert(!reply.done, "Load client exited during " + phase);
    const batch = JSON.parse(reply.value);
    assert.equal(batch.samples.length, count);
    return batch;
  }
  const batches = [];
  if (phase === "fixture") {
    // No concurrency for these tracker fixtures. Measure booking contention separately.
    for (const [index, client] of clients.entries()) batches.push(await runClient(client, index));
  } else {
    batches.push(...await Promise.all(clients.map(runClient)));
  }
  writeFileSync(dir + "/" + phase + ".json", JSON.stringify(batches) + "\n");
  // One elapsed interval and one percentile distribution for all containers.
  const start = Math.min(...batches.map(b => b.start));
  const end = Math.max(...batches.map(b => b.end));
  const samples = batches.flatMap(b => b.samples);
  const summary = stats(samples);
  const result = { phase, ...summary, elapsedMs: round(end - start),
    successfulRps: round((summary.requests - summary.failures) * 1000 / (end - start)),
    byRoute: Object.fromEntries(Object.entries(Object.groupBy(samples, s => s[0]))
      .map(([name, group]) => [name, stats(group)])) };
  if (phase === "book") result.matchedPairs = batches.reduce((n, b) => n + b.matchedPairs, 0);
  report.phases.push(result);
  console.error(phase, JSON.stringify({ ...summary, successfulRps: result.successfulRps }));
  return result;
}

try {
  await phase("discover", 2, 1);
  const fixture = await phase("fixture", 2, 1);
  assert.equal(fixture.failures, 0);
  await phase("warmup", 20, 1);
  await phase("read10", 200, 1);
  await phase("read30", 300, 3);
  await phase("read50", 500, 5);
  const bookings = await phase("book", 20, 2);
  report.saved = sql(`SELECT json_build_object(
    'orders',(SELECT count(*) FROM "FoodOrder"),
    'payments',(SELECT count(*) FROM "Payment"),
    'lines',(SELECT count(*) FROM "FoodOrderItem"),
    'correctOrders',(SELECT count(DISTINCT o.id) FROM "FoodOrder" o
      JOIN "Payment" p ON p."orderId"=o.id JOIN "FoodOrderItem" i ON i."orderId"=o.id
      WHERE p.method='COD' AND p.status='DUE' AND p."amountPaise"=16500 AND o.status='PENDING'
        AND i.quantity=2 AND i.price=65 AND o."deliveryFee"=35),
    'rides',(SELECT count(*) FROM "RideRequest"))`);
  console.log(JSON.stringify(report, null, 2));
  assert(report.phases.every(p => p.failures === 0), "Check failed samples in " + dir);
  assert.equal(bookings.matchedPairs, 80);
  assert.deepEqual(report.saved, { orders: 90, payments: 90, lines: 90, correctOrders: 90, rides: 50 });
} finally {
  for (const { proc } of clients) proc.stdin.end();
  writeFileSync(dir + "/report.json", JSON.stringify(report, null, 2) + "\n");
  console.error("Timing samples and report in " + dir);
}
