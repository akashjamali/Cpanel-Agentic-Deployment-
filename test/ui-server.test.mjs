/**
 * cPanel MCP Server - Local AI Planner UI Server Integration Tests
 *
 * @license MIT
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createUiServer } from "../build/ui-server.js";

function createFakeClient({ configured = true } = {}) {
  const calls = [];
  return {
    calls,
    isConfigured() {
      return configured;
    },
    getConfigSummary() {
      return configured ? { username: "secret-user", serverUrl: "https://panel.example.test:2083" } : null;
    },
    async uapi(module, func, params) {
      calls.push([module, func, params]);
      return { status: 1, errors: null, messages: null, data: {} };
    },
    destroy() {},
  };
}

async function withUiServer(client, fn, distDir) {
  const server = createUiServer(client, distDir);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    server.close();
  }
}

test("UI server exposes health and state-space metadata without calling cPanel or leaking credentials", async () => {
  const client = createFakeClient({ configured: true });
  await withUiServer(client, async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.cpanelConfigured, true);

    const spaceRes = await fetch(`${baseUrl}/api/state-space?goal=provision_laravel`);
    assert.equal(spaceRes.status, 200);
    const spaceText = await spaceRes.text();
    assert.equal(spaceText.includes("secret-user"), false);
    assert.equal(spaceText.includes("panel.example.test"), false);

    const space = JSON.parse(spaceText);
    assert.equal(space.goals.length, 5);
    assert.equal(space.operators.length, 16);
    assert.equal(client.calls.length, 0);
  });
});

test("UI server handles preset observations, planning algorithms, and benchmark comparisons", async () => {
  const client = createFakeClient({ configured: false });
  await withUiServer(client, async (baseUrl) => {
    for (const scenario of [
      "clean_account",
      "domain_only",
      "broken_ssl_perms",
      "high_load_clean_account",
    ]) {
      const res = await fetch(
        `${baseUrl}/api/observe?mode=preset&scenario=${scenario}&domain=example.com&goal=provision_laravel`
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.observations.scenario, scenario);
      assert.ok(typeof data.heuristic === "number");
    }

    const badScenario = await fetch(`${baseUrl}/api/observe?mode=preset&scenario=unknown_one`);
    assert.equal(badScenario.status, 400);

    for (const algorithm of ["bfs", "dfs", "ucs", "ufs", "astar"]) {
      const planRes = await fetch(`${baseUrl}/api/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal: "provision_nodejs",
          domain: "example.com",
          algorithm,
          state: {},
        }),
      });
      assert.equal(planRes.status, 200);
      const plan = await planRes.json();
      assert.equal(plan.found, true);
      assert.ok(plan.steps > 0);
    }

    const compareRes = await fetch(`${baseUrl}/api/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        goal: "provision_laravel",
        domain: "example.com",
        state: {},
        highLoad: false,
      }),
    });
    assert.equal(compareRes.status, 200);
    const compare = await compareRes.json();
    assert.equal(compare.results.ucs.totalCost, compare.results.astar.totalCost);
    assert.ok(compare.results.astar.nodesExpanded < compare.results.ucs.nodesExpanded);

    const badCompare = await fetch(`${baseUrl}/api/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        goal: "provision_laravel",
        domain: "not a domain!",
        state: {},
      }),
    });
    assert.equal(badCompare.status, 400);
  });
});

test("UI server serves built frontend HTML and blocks static directory escape", async () => {
  const client = createFakeClient({ configured: false });
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cpanel-mcp-ui-"));
  const fixtureDist = path.join(tempRoot, "dist");
  const missingDist = path.join(tempRoot, "missing-dist");
  fs.mkdirSync(fixtureDist, { recursive: true });
  fs.writeFileSync(path.join(fixtureDist, "index.html"), "<!doctype html><html><body><div id=\"root\"></div></body></html>");

  try {
    await withUiServer(client, async (baseUrl) => {
      const indexRes = await fetch(`${baseUrl}/`);
      assert.equal(indexRes.status, 200);
      const html = await indexRes.text();
      assert.ok(html.includes("<div id=\"root\"></div>"));

      const escapeRes = await fetch(`${baseUrl}/../../package.json`);
      assert.ok([200, 403].includes(escapeRes.status));
      const body = await escapeRes.text();
      assert.equal(body.includes("cpanel-mcp-server"), false);
    }, fixtureDist);

    await withUiServer(client, async (baseUrl) => {
      const missingRes = await fetch(`${baseUrl}/`);
      assert.equal(missingRes.status, 404);
      const err = await missingRes.json();
      assert.match(err.error, /Frontend build not found/);
    }, missingDist);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
