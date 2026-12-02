/**
 * cPanel MCP Server - AI Planner, Heuristic & Search Algorithm Tests
 *
 * @license MIT
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  createEmptyState,
  createPlanningProblem,
  DEFAULT_RESOURCE_LOAD,
  encodeState,
  HIGH_LOAD_RESOURCE_CONTEXT,
} from "../build/planner/domain.js";
import {
  astarSearch,
  bfsSearch,
  compareSearchAlgorithms,
  dfsSearch,
  runSearchAlgorithm,
  ucsSearch,
} from "../build/planner/algorithms.js";
import { registerPlannerTools } from "../build/tools/planner.js";

function replayPlan(problem, plan) {
  let state = problem.initialState;
  let totalCost = 0;

  for (const step of plan) {
    const op = problem.operators.find((o) => o.id === step.operatorId);
    assert.ok(op, `Operator ${step.operatorId} must exist`);
    assert.equal(op.preconditions(state), true, `Precondition failed for ${op.id}`);
    const cost = problem.stepCost(op, state);
    assert.equal(cost, step.cost, `Cost mismatch for ${op.id}`);
    state = op.apply(state);
    totalCost += cost;
    assert.equal(encodeState(state), step.resultingStateKey);
  }

  assert.equal(problem.isGoal(state), true, "Replayed plan must satisfy goal");
  return totalCost;
}

test("BFS, DFS, UCS (UFS), and A* all find valid plans for provision_laravel", () => {
  const problem = createPlanningProblem({
    goalId: "provision_laravel",
    domainName: "app.example.com",
  });

  const report = compareSearchAlgorithms(problem);

  for (const algo of ["bfs", "dfs", "ucs", "astar"]) {
    const res = report.results[algo];
    assert.equal(res.found, true, `${algo} must find a valid plan`);
    assert.equal(res.terminationReason, "goal_reached");
    const replayedCost = replayPlan(problem, res.plan);
    assert.equal(replayedCost, res.totalCost, `${algo} replayed cost must match`);
  }

  // BFS minimizes step count (picks heavy single-step bundles where available)
  assert.ok(
    report.results.bfs.steps <= report.results.ucs.steps,
    `Expected BFS steps (${report.results.bfs.steps}) <= UCS steps (${report.results.ucs.steps})`
  );
  assert.ok(
    report.results.bfs.totalCost > report.results.ucs.totalCost,
    `Expected BFS unweighted cost (${report.results.bfs.totalCost}) > UCS optimal cost (${report.results.ucs.totalCost})`
  );

  // UCS and A* both find the exact optimal minimum cost
  assert.equal(
    report.results.astar.totalCost,
    report.results.ucs.totalCost,
    "A* must match UCS optimal cost"
  );

  // A* expands strictly fewer nodes than UCS thanks to the admissible heuristic
  assert.ok(
    report.results.astar.nodesExpanded < report.results.ucs.nodesExpanded,
    `Expected A* expansions (${report.results.astar.nodesExpanded}) < UCS expansions (${report.results.ucs.nodesExpanded})`
  );
});

test("'ufs' alias maps cleanly to UCS optimal search", () => {
  const problem = createPlanningProblem({
    goalId: "provision_nodejs",
    domainName: "api.example.com",
  });

  const ucs = ucsSearch(problem);
  const ufs = runSearchAlgorithm(problem, "ufs");
  assert.equal(ufs.found, true);
  assert.equal(ufs.algorithm, "ucs");
  assert.equal(ufs.requestedAlgorithm, "ufs");
  assert.equal(ufs.totalCost, ucs.totalCost);
  assert.deepEqual(
    ufs.plan.map((s) => s.operatorId),
    ucs.plan.map((s) => s.operatorId)
  );
});

test("DFS enforces maxDepth bound cleanly without hanging", () => {
  const problem = createPlanningProblem({
    goalId: "provision_laravel",
    domainName: "deep.example.com",
    maxDepth: 2,
  });

  const dfs = dfsSearch(problem);
  assert.equal(dfs.found, false);
  assert.equal(dfs.terminationReason, "depth_limit");
});

test("Heuristic h(s) is admissible and consistent across all reachable states", () => {
  for (const load of [DEFAULT_RESOURCE_LOAD, HIGH_LOAD_RESOURCE_CONTEXT]) {
    const problem = createPlanningProblem({
      goalId: "provision_laravel",
      domainName: "verify.example.com",
      initialState: createEmptyState(),
      resourceLoad: load,
    });

    // Explore all reachable states via BFS without early exit
    const visited = new Map();
    const queue = [problem.initialState];
    visited.set(encodeState(problem.initialState), problem.initialState);

    let head = 0;
    while (head < queue.length) {
      const s = queue[head++];
      const hS = problem.heuristic(s);
      assert.ok(hS >= 0, "Heuristic must be non-negative");
      if (problem.isGoal(s)) {
        assert.equal(hS, 0, "Heuristic at goal state must be 0");
      }

      for (const op of problem.operators) {
        if (!op.preconditions(s)) continue;
        const next = op.apply(s);
        const cost = problem.stepCost(op, s);
        const hNext = problem.heuristic(next);

        // Consistency: h(s) <= c(s, a, s') + h(s')
        assert.ok(
          hS <= cost + hNext,
          `Consistency violated at ${encodeState(s)} --(${op.id}, cost=${cost})--> ${encodeState(next)}: h(s)=${hS}, c+h(s')=${cost + hNext}`
        );

        const nextKey = encodeState(next);
        if (!visited.has(nextKey)) {
          visited.set(nextKey, next);
          queue.push(next);
        }
      }
    }

    assert.ok(visited.size > 20, "State space should contain non-trivial reachable states");

    // Sample admissibility against exact UCS optimal remaining cost h*(s)
    let checked = 0;
    for (const s of visited.values()) {
      if (checked % 15 === 0 || problem.isGoal(s)) {
        const subProblem = createPlanningProblem({
          goalId: "provision_laravel",
          domainName: "verify.example.com",
          initialState: s,
          resourceLoad: load,
        });
        const optimal = ucsSearch(subProblem);
        assert.equal(optimal.found, true);
        assert.ok(
          subProblem.heuristic(s) <= optimal.totalCost,
          `Admissibility violated at ${encodeState(s)}: h=${subProblem.heuristic(s)} > h*=${optimal.totalCost}`
        );
      }
      checked++;
    }
  }
});

test("Planner MCP tools reject invalid domains and traversal paths before planning", async () => {
  const handlers = new Map();
  const server = {
    tool(name, ...args) {
      handlers.set(name, args.at(-1));
    },
  };
  const dummyClient = {};
  registerPlannerTools(server, dummyClient);

  const badDomain = await handlers.get("plan_cpanel_workflow")({
    algorithm: "astar",
    goal: "provision_laravel",
    domain: "invalid domain!",
    observe_live: false,
    scenario: "clean_account",
    max_depth: 30,
    max_expansions: 10000,
  });
  assert.equal(badDomain.isError, true);

  const badPath = await handlers.get("observe_cpanel_state")({
    domain: "app.example.com",
    goal: "provision_laravel",
    observe_live: false,
    scenario: "clean_account",
    project_root: "public_html/%2e%2e/secret",
  });
  assert.equal(badPath.isError, true);

  const validCompare = await handlers.get("compare_search_algorithms")({
    goal: "provision_nodejs",
    domain: "api.example.com",
    observe_live: false,
    scenario: "clean_account",
  });
  assert.notEqual(validCompare.isError, true);
  assert.ok(validCompare.content[0].text.includes("astarVsUcsNodeReductionPercent"));
});
