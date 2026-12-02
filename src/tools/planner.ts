/**
 * cPanel MCP Server - AI Planning & Search Tools (BFS, DFS, UCS/UFS, A*)
 *
 * Strictly non-destructive planning and live read-only state observation.
 * Computes optimal or heuristic-guided cPanel workflows without mutating server state.
 *
 * @license MIT
 */

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CpanelClient } from "../cpanel-api.js";
import { handleToolCall, formatData, formatSuccess } from "../tool-helpers.js";
import { validateDomain, validatePath } from "../validation.js";
import {
  buildOperators,
  computeOperatorCost,
  createPlanningProblem,
  DEFAULT_RESOURCE_LOAD,
  encodeState,
  GOAL_SPECIFICATIONS,
  HIGH_LOAD_RESOURCE_CONTEXT,
} from "../planner/domain.js";
import {
  compareSearchAlgorithms,
  runSearchAlgorithm,
} from "../planner/algorithms.js";
import {
  buildPresetScenario,
  observeLiveCpanelState,
} from "../planner/observe.js";
import type {
  CpanelPlanningState,
  PlanningGoalId,
  ResourceLoadContext,
} from "../planner/types.js";

const GOAL_ENUM = z.enum([
  "provision_laravel",
  "provision_nodejs",
  "provision_python",
  "provision_static_site",
  "repair_https_and_db",
]);

const SCENARIO_ENUM = z.enum([
  "clean_account",
  "domain_only",
  "broken_ssl_perms",
  "high_load_clean_account",
]);

const ALGORITHM_ENUM = z.enum(["bfs", "dfs", "ucs", "ufs", "astar"]);

export function registerPlannerTools(server: McpServer, client: CpanelClient): void {
  server.tool(
    "describe_cpanel_state_space",
    "Return the formal AI problem formulation (initial state schema, operators with preconditions/effects/costs, goal tests, and admissible heuristic) for cPanel planning",
    {
      goal: GOAL_ENUM.default("provision_laravel").describe("Target hosting goal specification"),
      high_load: z
        .boolean()
        .default(false)
        .describe("Show operator costs under high server CPU/RAM/inode load"),
    },
    async ({ goal, high_load }) =>
      handleToolCall(async () => {
        const spec = GOAL_SPECIFICATIONS[goal as PlanningGoalId];
        const load = high_load ? HIGH_LOAD_RESOURCE_CONTEXT : DEFAULT_RESOURCE_LOAD;
        const operators = buildOperators(spec);

        return formatData({
          problemFormulation: {
            stateSpaceVariables: [
              "domainReady (boolean)",
              "docrootValid (boolean)",
              "runtimeConfigured (boolean)",
              "codeDeployed ('none' | 'archive' | 'git')",
              "depsInstalled (boolean)",
              "dbCreated (boolean)",
              "dbUserGranted (boolean)",
              "envConfigured (boolean)",
              "permsHardened (boolean)",
              "sslMode ('none' | 'autossl' | 'custom')",
              "dnsConfigured (boolean)",
              "schedulerActive (boolean)",
            ],
            goalSpecification: spec,
            resourceLoadContext: load,
            heuristicDefinition:
              "Admissible & consistent disjoint-partition lower bound: h(s) = sum over independent unsatisfied goal partitions of the minimum operator cost inside that partition.",
            algorithmsSupported: [
              "bfs (Breadth-First Search — fewest steps)",
              "dfs (Depth-First Search — bounded stack exploration)",
              "ucs / ufs (Uniform Cost Search — minimum cumulative g(n))",
              "astar (A* Search — minimum f(n) = g(n) + h(n))",
            ],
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
          },
        });
      })
  );

  server.tool(
    "observe_cpanel_state",
    "Safely observe cPanel state in read-only mode (or build a preset scenario) and compute its canonical AI state encoding and heuristic estimate",
    {
      domain: z.string().describe("Target domain or subdomain (e.g. 'app.example.com')"),
      goal: GOAL_ENUM.default("provision_laravel").describe("Target goal to evaluate heuristic against"),
      observe_live: z
        .boolean()
        .default(false)
        .describe("If true, runs read-only cPanel UAPI/API2 queries to inspect live state; if false, uses preset scenario"),
      scenario: SCENARIO_ENUM
        .default("clean_account")
        .describe("Preset state scenario when observe_live is false"),
      project_root: z
        .string()
        .optional()
        .describe("Optional cPanel path (e.g. 'public_html' or 'laravel/app') to check for .env/code in live mode"),
    },
    async ({ domain, goal, observe_live, scenario, project_root }) =>
      handleToolCall(async () => {
        const cleanDomain = validateDomain(domain);
        if (project_root) validatePath(project_root);

        let state: CpanelPlanningState;
        let load: ResourceLoadContext;
        let observations: Record<string, unknown> = { mode: "simulated_preset", scenario };

        if (observe_live) {
          const live = await observeLiveCpanelState(client, cleanDomain, project_root);
          state = live.state;
          load = live.load;
          observations = { mode: "live_read_only", ...live.observations };
        } else {
          const preset = buildPresetScenario(scenario);
          state = preset.state;
          load = preset.load;
        }

        const problem = createPlanningProblem({
          goalId: goal as PlanningGoalId,
          domainName: cleanDomain,
          initialState: state,
          resourceLoad: load,
        });

        return formatData({
          domain: cleanDomain,
          goal,
          stateKey: encodeState(state),
          goalAlreadySatisfied: problem.isGoal(state),
          admissibleHeuristicH: problem.heuristic(state),
          state,
          resourceLoad: load,
          observations,
        });
      })
  );

  server.tool(
    "plan_cpanel_workflow",
    "Compute an AI search plan (BFS, DFS, UCS/UFS, or A*) to reach a cPanel hosting goal without mutating cPanel",
    {
      algorithm: ALGORITHM_ENUM
        .default("astar")
        .describe("Search algorithm: 'bfs', 'dfs', 'ucs' (or 'ufs'), or 'astar'"),
      goal: GOAL_ENUM.default("provision_laravel").describe("Target hosting goal"),
      domain: z.string().default("app.example.com").describe("Target domain/subdomain name"),
      observe_live: z
        .boolean()
        .default(false)
        .describe("Inspect live cPanel state (read-only) as the initial state instead of a preset scenario"),
      scenario: SCENARIO_ENUM
        .default("clean_account")
        .describe("Preset initial state when observe_live is false"),
      project_root: z
        .string()
        .optional()
        .describe("Optional project root path for live read-only inspection"),
      max_depth: z.number().int().min(1).max(100).default(30).describe("Safety depth bound for DFS"),
      max_expansions: z
        .number()
        .int()
        .min(10)
        .max(50_000)
        .default(10_000)
        .describe("Safety limit on node expansions"),
    },
    async ({
      algorithm,
      goal,
      domain,
      observe_live,
      scenario,
      project_root,
      max_depth,
      max_expansions,
    }) =>
      handleToolCall(async () => {
        const cleanDomain = validateDomain(domain);
        if (project_root) validatePath(project_root);

        const initial = observe_live
          ? await observeLiveCpanelState(client, cleanDomain, project_root)
          : buildPresetScenario(scenario);

        const problem = createPlanningProblem({
          goalId: goal as PlanningGoalId,
          domainName: cleanDomain,
          initialState: initial.state,
          resourceLoad: initial.load,
          maxDepth: max_depth,
          maxExpansions: max_expansions,
        });

        const result = runSearchAlgorithm(problem, algorithm);

        return formatSuccess(
          `AI Plan generated using ${result.algorithm.toUpperCase()} for '${cleanDomain}' (${goal}) — dry-run plan only, no cPanel changes made.`,
          {
            source: observe_live ? "live_read_only" : `preset:${scenario}`,
            initialStateKey: encodeState(initial.state),
            initialHeuristic: problem.heuristic(initial.state),
            resourceLoad: initial.load,
            ...result,
          }
        );
      })
  );

  server.tool(
    "compare_search_algorithms",
    "Run BFS, DFS, UCS (UFS), and A* side-by-side on the same cPanel planning problem and compare path steps, cost, nodes expanded, frontier size, and runtime",
    {
      goal: GOAL_ENUM.default("provision_laravel").describe("Target hosting goal"),
      domain: z.string().default("app.example.com").describe("Target domain/subdomain name"),
      observe_live: z
        .boolean()
        .default(false)
        .describe("Inspect live cPanel state (read-only) as the initial state"),
      scenario: SCENARIO_ENUM
        .default("clean_account")
        .describe("Preset initial state when observe_live is false"),
      project_root: z
        .string()
        .optional()
        .describe("Optional project root path for live read-only inspection"),
    },
    async ({ goal, domain, observe_live, scenario, project_root }) =>
      handleToolCall(async () => {
        const cleanDomain = validateDomain(domain);
        if (project_root) validatePath(project_root);

        const initial = observe_live
          ? await observeLiveCpanelState(client, cleanDomain, project_root)
          : buildPresetScenario(scenario);

        const problem = createPlanningProblem({
          goalId: goal as PlanningGoalId,
          domainName: cleanDomain,
          initialState: initial.state,
          resourceLoad: initial.load,
        });

        const report = compareSearchAlgorithms(problem);
        return formatSuccess(
          `Compared BFS, DFS, UCS (UFS), and A* for '${cleanDomain}' (${goal}) — dry-run only, zero cPanel mutations.`,
          report
        );
      })
  );
}
