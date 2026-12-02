#!/usr/bin/env node
/**
 * cPanel MCP Server - Local AI Planner Web UI Server (Read-Only / Dry-Run)
 *
 * Serves the React + shadcn/ui dashboard (frontend/dist) and exposes
 * localhost-only JSON endpoints backed by src/planner/ and read-only CpanelClient.
 *
 * @license MIT
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./env.js";
import { CpanelClient, CpanelApiError } from "./cpanel-api.js";
import { validateDomain, validatePath } from "./validation.js";
import {
  buildOperators,
  computeOperatorCost,
  createEmptyState,
  createPlanningProblem,
  DEFAULT_RESOURCE_LOAD,
  encodeState,
  GOAL_SPECIFICATIONS,
  HIGH_LOAD_RESOURCE_CONTEXT,
} from "./planner/domain.js";
import {
  compareSearchAlgorithms,
  runSearchAlgorithm,
} from "./planner/algorithms.js";
import {
  buildPresetScenario,
  observeLiveCpanelState,
  type ScenarioPresetId,
} from "./planner/observe.js";
import type {
  CpanelPlanningState,
  PlanningGoalId,
  ResourceLoadContext,
  SearchAlgorithmId,
} from "./planner/types.js";

const HOST = "127.0.0.1";
const PORT = Number(process.env.CPANEL_UI_PORT) || 3001;
const MAX_BODY_BYTES = 64 * 1024;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "..", "frontend", "dist");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new CpanelApiError("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf-8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(typeof parsed === "object" && parsed !== null ? parsed : {});
      } catch {
        reject(new CpanelApiError("Invalid JSON request body"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

const VALID_SCENARIOS: ReadonlySet<ScenarioPresetId> = new Set([
  "clean_account",
  "domain_only",
  "broken_ssl_perms",
  "high_load_clean_account",
]);

function parseScenarioId(value: unknown): ScenarioPresetId {
  const str = String(value ?? "clean_account") as ScenarioPresetId;
  if (VALID_SCENARIOS.has(str)) return str;
  throw new CpanelApiError(`Unsupported preset scenario: ${str}`);
}

function parseGoalId(value: unknown): PlanningGoalId {
  const str = String(value ?? "provision_laravel");
  if (str in GOAL_SPECIFICATIONS) return str as PlanningGoalId;
  throw new CpanelApiError(`Unsupported goal: ${str}`);
}

function parseAlgorithmId(value: unknown): SearchAlgorithmId {
  const str = String(value ?? "astar");
  if (["bfs", "dfs", "ucs", "ufs", "astar"].includes(str)) {
    return str as SearchAlgorithmId;
  }
  throw new CpanelApiError(`Unsupported algorithm: ${str}`);
}

function sanitizeState(raw: unknown): CpanelPlanningState {
  const base = createEmptyState();
  if (!raw || typeof raw !== "object") return base;
  const s = raw as Record<string, unknown>;
  return {
    domainReady: Boolean(s.domainReady),
    docrootValid: Boolean(s.docrootValid),
    runtimeConfigured: Boolean(s.runtimeConfigured),
    codeDeployed:
      s.codeDeployed === "git" || s.codeDeployed === "archive" ? s.codeDeployed : "none",
    depsInstalled: Boolean(s.depsInstalled),
    dbCreated: Boolean(s.dbCreated),
    dbUserGranted: Boolean(s.dbUserGranted),
    envConfigured: Boolean(s.envConfigured),
    permsHardened: Boolean(s.permsHardened),
    sslMode: s.sslMode === "autossl" || s.sslMode === "custom" ? s.sslMode : "none",
    dnsConfigured: Boolean(s.dnsConfigured),
    schedulerActive: Boolean(s.schedulerActive),
  };
}

function sanitizeLoad(raw: unknown, highLoad?: boolean): ResourceLoadContext {
  if (highLoad) return { ...HIGH_LOAD_RESOURCE_CONTEXT };
  if (!raw || typeof raw !== "object") return { ...DEFAULT_RESOURCE_LOAD };
  const l = raw as Record<string, unknown>;
  return {
    cpuPercent: Math.max(0, Math.min(100, Number(l.cpuPercent) || DEFAULT_RESOURCE_LOAD.cpuPercent)),
    memoryPercent: Math.max(0, Math.min(100, Number(l.memoryPercent) || DEFAULT_RESOURCE_LOAD.memoryPercent)),
    inodesUsedPercent: Math.max(
      0,
      Math.min(100, Number(l.inodesUsedPercent) || DEFAULT_RESOURCE_LOAD.inodesUsedPercent)
    ),
  };
}

function serveStatic(reqPath: string, res: http.ServerResponse, distDir: string = DIST_DIR): void {
  if (!fs.existsSync(distDir)) {
    sendJson(res, 404, {
      error: "Frontend build not found. Run 'cd frontend && npm run build' or start 'npm run dev' in frontend/.",
    });
    return;
  }

  const relative = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  const resolved = path.resolve(distDir, relative);
  if (resolved !== distDir && !resolved.startsWith(distDir + path.sep)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const target = fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? resolved
    : path.join(distDir, "index.html");

  const ext = path.extname(target);
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
}

export function createUiServer(cpanelClient: CpanelClient, distDir: string = DIST_DIR): http.Server {
  const resolvedDistDir = path.resolve(distDir);
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

      if (url.pathname === "/api/health" && req.method === "GET") {
        sendJson(res, 200, {
          ok: true,
          cpanelConfigured: cpanelClient.isConfigured(),
          frontendBuilt: fs.existsSync(resolvedDistDir),
        });
        return;
      }

      if (url.pathname === "/api/state-space" && req.method === "GET") {
        const goalId = parseGoalId(url.searchParams.get("goal"));
        const highLoad = url.searchParams.get("highLoad") === "true";
        const spec = GOAL_SPECIFICATIONS[goalId];
        const load = highLoad ? HIGH_LOAD_RESOURCE_CONTEXT : DEFAULT_RESOURCE_LOAD;
        const operators = buildOperators(spec);

        sendJson(res, 200, {
          goals: Object.values(GOAL_SPECIFICATIONS),
          goalSpecification: spec,
          resourceLoad: load,
          cpanelConfigured: cpanelClient.isConfigured(),
          operators: operators.map((op) => ({
            id: op.id,
            name: op.name,
            mcpTool: op.mcpTool,
            partition: op.partition,
            baseCost: op.baseCost,
            effectiveCost: computeOperatorCost(op, load),
            requiresConfirmation: op.requiresConfirmation,
            description: op.description,
          })),
        });
        return;
      }

      if (url.pathname === "/api/observe" && req.method === "GET") {
        const domain = validateDomain(url.searchParams.get("domain") || "app.example.com");
        const goalId = parseGoalId(url.searchParams.get("goal"));
        const mode = url.searchParams.get("mode") || "preset";
        const scenario = parseScenarioId(url.searchParams.get("scenario"));
        const projectRoot = url.searchParams.get("project_root") || undefined;
        if (projectRoot) validatePath(projectRoot);

        let state: CpanelPlanningState;
        let load: ResourceLoadContext;
        let observations: Record<string, unknown>;
        let domains: string[] = [];

        if (mode === "live") {
          if (!cpanelClient.isConfigured()) {
            throw new CpanelApiError("cPanel credentials are not configured for live observation.");
          }
          const live = await observeLiveCpanelState(cpanelClient, domain, projectRoot);
          state = live.state;
          load = live.load;
          observations = { mode: "live_read_only", ...live.observations };
          try {
            const domRes = await cpanelClient.uapi("DomainInfo", "domains_data", { format: "hash" });
            const dData = domRes.data as Record<string, unknown> | undefined;
            const main = dData?.main_domain as Record<string, unknown> | undefined;
            if (main?.domain) domains.push(String(main.domain));
            const subs = Array.isArray(dData?.sub_domains) ? dData.sub_domains : [];
            for (const s of subs as Array<Record<string, unknown>>) {
              if (s.domain) domains.push(String(s.domain));
            }
            const addons = Array.isArray(dData?.addon_domains) ? dData.addon_domains : [];
            for (const a of addons as Array<Record<string, unknown>>) {
              if (a.domain) domains.push(String(a.domain));
            }
          } catch {
            // keep empty list if transient error
          }
        } else {
          const preset = buildPresetScenario(scenario);
          state = preset.state;
          load = preset.load;
          observations = { mode: "preset", scenario };
        }

        const problem = createPlanningProblem({
          goalId,
          domainName: domain,
          initialState: state,
          resourceLoad: load,
        });

        sendJson(res, 200, {
          domain,
          goal: goalId,
          stateKey: encodeState(state),
          goalAlreadySatisfied: problem.isGoal(state),
          heuristic: problem.heuristic(state),
          state,
          resourceLoad: load,
          domains,
          observations,
        });
        return;
      }

      if (url.pathname === "/api/plan" && req.method === "POST") {
        const body = await readJsonBody(req);
        const domain = validateDomain(String(body.domain || "app.example.com"));
        const goalId = parseGoalId(body.goal);
        const algorithm = parseAlgorithmId(body.algorithm);
        const state = sanitizeState(body.state);
        const load = sanitizeLoad(body.resourceLoad, Boolean(body.highLoad));

        const problem = createPlanningProblem({
          goalId,
          domainName: domain,
          initialState: state,
          resourceLoad: load,
        });

        const metrics = runSearchAlgorithm(problem, algorithm);
        sendJson(res, 200, {
          initialStateKey: encodeState(state),
          initialHeuristic: problem.heuristic(state),
          resourceLoad: load,
          ...metrics,
        });
        return;
      }

      if (url.pathname === "/api/compare" && req.method === "POST") {
        const body = await readJsonBody(req);
        const domain = validateDomain(String(body.domain || "app.example.com"));
        const goalId = parseGoalId(body.goal);
        const state = sanitizeState(body.state);
        const load = sanitizeLoad(body.resourceLoad, Boolean(body.highLoad));

        const problem = createPlanningProblem({
          goalId,
          domainName: domain,
          initialState: state,
          resourceLoad: load,
        });

        const report = compareSearchAlgorithms(problem);
        sendJson(res, 200, report);
        return;
      }

      serveStatic(url.pathname, res, resolvedDistDir);
    } catch (err) {
      const status = err instanceof CpanelApiError ? 400 : 500;
      sendJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

async function main() {
  loadEnv();
  const cpanelClient = new CpanelClient();
  const server = createUiServer(cpanelClient);

  server.listen(PORT, HOST, () => {
    console.error(`[UI Server] Agentic Deployment UI API running at http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    cpanelClient.destroy();
    server.close(() => process.exit(0));
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error("[UI Server Fatal]", err);
    process.exit(1);
  });
}
