/**
 * cPanel MCP Server - Classical AI Search Algorithms (BFS, DFS, UCS/UFS, A*)
 *
 * Implements graph search over the cPanel hosting state space with cycle
 * prevention, bounded resource limits, and comparative search telemetry.
 *
 * @license MIT
 */

import { encodeState } from "./domain.js";
import type {
  CpanelPlanningState,
  PlannedStep,
  PlanningOperator,
  PlanningProblem,
  SearchAlgorithmId,
  SearchMetrics,
  TraceNode,
} from "./types.js";

const MAX_TRACE_NODES = 60;

interface SearchNode {
  state: CpanelPlanningState;
  stateKey: string;
  parent: SearchNode | null;
  operator: PlanningOperator | null;
  depth: number;
  g: number;
  h: number;
  f: number;
  seq: number;
}

class MinHeap<T> {
  private items: T[] = [];

  constructor(private readonly compare: (a: T, b: T) => number) {}

  get size(): number {
    return this.items.length;
  }

  push(item: T): void {
    this.items.push(item);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): T | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(index: number): void {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.compare(this.items[index], this.items[parent]) >= 0) break;
      [this.items[index], this.items[parent]] = [this.items[parent], this.items[index]];
      index = parent;
    }
  }

  private sinkDown(index: number): void {
    const n = this.items.length;
    while (true) {
      let smallest = index;
      const left = 2 * index + 1;
      const right = 2 * index + 2;

      if (left < n && this.compare(this.items[left], this.items[smallest]) < 0) {
        smallest = left;
      }
      if (right < n && this.compare(this.items[right], this.items[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === index) break;
      [this.items[index], this.items[smallest]] = [this.items[smallest], this.items[index]];
      index = smallest;
    }
  }
}

function reconstructPlan(goalNode: SearchNode): PlannedStep[] {
  const chain: SearchNode[] = [];
  let curr: SearchNode | null = goalNode;
  while (curr && curr.operator) {
    chain.push(curr);
    curr = curr.parent;
  }
  chain.reverse();

  return chain.map((node, idx) => {
    const stepCost = node.parent ? node.g - node.parent.g : node.g;
    return {
      stepNumber: idx + 1,
      operatorId: node.operator!.id,
      actionName: node.operator!.name,
      mcpTool: node.operator!.mcpTool,
      cost: stepCost,
      cumulativeCost: node.g,
      heuristicAfter: node.h,
      requiresConfirmation: node.operator!.requiresConfirmation,
      resultingStateKey: node.stateKey,
    };
  });
}

function getSuccessors(
  node: SearchNode,
  problem: PlanningProblem,
  seqCounter: { value: number }
): SearchNode[] {
  const successors: SearchNode[] = [];
  for (const op of problem.operators) {
    if (!op.preconditions(node.state)) continue;
    const nextState = op.apply(node.state);
    const nextKey = encodeState(nextState);
    if (nextKey === node.stateKey) continue;

    const cost = problem.stepCost(op, node.state);
    const g = node.g + cost;
    const h = problem.heuristic(nextState);
    successors.push({
      state: nextState,
      stateKey: nextKey,
      parent: node,
      operator: op,
      depth: node.depth + 1,
      g,
      h,
      f: g + h,
      seq: seqCounter.value++,
    });
  }
  return successors;
}

function buildResult(params: {
  algorithm: "bfs" | "dfs" | "ucs" | "astar";
  requestedAlgorithm: SearchAlgorithmId;
  goalNode: SearchNode | null;
  terminationReason: SearchMetrics["terminationReason"];
  nodesExpanded: number;
  nodesGenerated: number;
  maxFrontierSize: number;
  startTimeNs: bigint;
  exploredTrace: TraceNode[];
}): SearchMetrics {
  const durationMs = Number(process.hrtime.bigint() - params.startTimeNs) / 1_000_000;
  const plan = params.goalNode ? reconstructPlan(params.goalNode) : [];
  return {
    algorithm: params.algorithm,
    requestedAlgorithm: params.requestedAlgorithm,
    found: params.goalNode !== null,
    terminationReason: params.terminationReason,
    steps: plan.length,
    totalCost: params.goalNode ? params.goalNode.g : 0,
    nodesExpanded: params.nodesExpanded,
    nodesGenerated: params.nodesGenerated,
    maxFrontierSize: params.maxFrontierSize,
    durationMs: Number(durationMs.toFixed(4)),
    plan,
    finalState: params.goalNode ? params.goalNode.state : null,
    exploredTrace: params.exploredTrace,
  };
}

function recordTrace(trace: TraceNode[], node: SearchNode, isGoal: boolean): void {
  if (trace.length >= MAX_TRACE_NODES) return;
  trace.push({
    order: trace.length + 1,
    stateKey: node.stateKey,
    parentKey: node.parent ? node.parent.stateKey : null,
    operatorId: node.operator ? node.operator.id : null,
    actionName: node.operator ? node.operator.name : null,
    depth: node.depth,
    g: node.g,
    h: node.h,
    f: node.f,
    isGoal,
  });
}

/**
 * 1. Breadth-First Search (BFS)
 * Explores states level-by-level via a FIFO queue; guaranteed minimum step count.
 */
export function bfsSearch(problem: PlanningProblem): SearchMetrics {
  const startTimeNs = process.hrtime.bigint();
  const maxExpansions = problem.maxExpansions ?? 10_000;
  const seqCounter = { value: 1 };

  const exploredTrace: TraceNode[] = [];
  const root: SearchNode = {
    state: problem.initialState,
    stateKey: encodeState(problem.initialState),
    parent: null,
    operator: null,
    depth: 0,
    g: 0,
    h: problem.heuristic(problem.initialState),
    f: problem.heuristic(problem.initialState),
    seq: 0,
  };

  if (problem.isGoal(root.state)) {
    recordTrace(exploredTrace, root, true);
    return buildResult({
      algorithm: "bfs",
      requestedAlgorithm: "bfs",
      goalNode: root,
      terminationReason: "goal_reached",
      nodesExpanded: 0,
      nodesGenerated: 1,
      maxFrontierSize: 1,
      startTimeNs,
      exploredTrace,
    });
  }

  const queue: SearchNode[] = [root];
  let head = 0;
  const visited = new Set<string>([root.stateKey]);
  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let maxFrontierSize = 1;

  while (head < queue.length) {
    if (nodesExpanded >= maxExpansions) {
      return buildResult({
        algorithm: "bfs",
        requestedAlgorithm: "bfs",
        goalNode: null,
        terminationReason: "expansion_limit",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    const current = queue[head++];
    recordTrace(exploredTrace, current, false);
    nodesExpanded++;

    for (const next of getSuccessors(current, problem, seqCounter)) {
      if (visited.has(next.stateKey)) continue;
      visited.add(next.stateKey);
      nodesGenerated++;

      if (problem.isGoal(next.state)) {
        recordTrace(exploredTrace, next, true);
        maxFrontierSize = Math.max(maxFrontierSize, queue.length - head);
        return buildResult({
          algorithm: "bfs",
          requestedAlgorithm: "bfs",
          goalNode: next,
          terminationReason: "goal_reached",
          nodesExpanded,
          nodesGenerated,
          maxFrontierSize,
          startTimeNs,
          exploredTrace,
        });
      }

      queue.push(next);
      maxFrontierSize = Math.max(maxFrontierSize, queue.length - head);
    }
  }

  return buildResult({
    algorithm: "bfs",
    requestedAlgorithm: "bfs",
    goalNode: null,
    terminationReason: "exhausted",
    nodesExpanded,
    nodesGenerated,
    maxFrontierSize,
    startTimeNs,
    exploredTrace,
  });
}

/**
 * 2. Depth-First Search (DFS)
 * Explores deep along the active branch using a LIFO stack, bounded by maxDepth
 * and visited-state tracking for cycle safety.
 */
export function dfsSearch(problem: PlanningProblem): SearchMetrics {
  const startTimeNs = process.hrtime.bigint();
  const maxExpansions = problem.maxExpansions ?? 10_000;
  const maxDepth = problem.maxDepth ?? 30;
  const seqCounter = { value: 1 };

  const exploredTrace: TraceNode[] = [];
  const root: SearchNode = {
    state: problem.initialState,
    stateKey: encodeState(problem.initialState),
    parent: null,
    operator: null,
    depth: 0,
    g: 0,
    h: problem.heuristic(problem.initialState),
    f: problem.heuristic(problem.initialState),
    seq: 0,
  };

  const stack: SearchNode[] = [root];
  const visited = new Set<string>();
  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let maxFrontierSize = 1;
  let hitDepthLimit = false;

  while (stack.length > 0) {
    if (nodesExpanded >= maxExpansions) {
      return buildResult({
        algorithm: "dfs",
        requestedAlgorithm: "dfs",
        goalNode: null,
        terminationReason: "expansion_limit",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    const current = stack.pop()!;
    if (visited.has(current.stateKey)) continue;
    visited.add(current.stateKey);

    if (problem.isGoal(current.state)) {
      recordTrace(exploredTrace, current, true);
      return buildResult({
        algorithm: "dfs",
        requestedAlgorithm: "dfs",
        goalNode: current,
        terminationReason: "goal_reached",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    if (current.depth >= maxDepth) {
      hitDepthLimit = true;
      continue;
    }

    recordTrace(exploredTrace, current, false);
    nodesExpanded++;
    const successors = getSuccessors(current, problem, seqCounter);
    // Push in reverse so first operator is popped first
    for (let i = successors.length - 1; i >= 0; i--) {
      const next = successors[i];
      if (!visited.has(next.stateKey)) {
        nodesGenerated++;
        stack.push(next);
      }
    }
    maxFrontierSize = Math.max(maxFrontierSize, stack.length);
  }

  return buildResult({
    algorithm: "dfs",
    requestedAlgorithm: "dfs",
    goalNode: null,
    terminationReason: hitDepthLimit ? "depth_limit" : "exhausted",
    nodesExpanded,
    nodesGenerated,
    maxFrontierSize,
    startTimeNs,
    exploredTrace,
  });
}

/**
 * 3. Uniform Cost Search (UCS / "UFS")
 * Expands the node with the lowest cumulative path cost g(n) via a min-heap.
 * Guaranteed optimal when all action costs > 0.
 */
export function ucsSearch(
  problem: PlanningProblem,
  requestedAlgorithm: SearchAlgorithmId = "ucs"
): SearchMetrics {
  const startTimeNs = process.hrtime.bigint();
  const maxExpansions = problem.maxExpansions ?? 10_000;
  const seqCounter = { value: 1 };

  const exploredTrace: TraceNode[] = [];
  const root: SearchNode = {
    state: problem.initialState,
    stateKey: encodeState(problem.initialState),
    parent: null,
    operator: null,
    depth: 0,
    g: 0,
    h: problem.heuristic(problem.initialState),
    f: 0,
    seq: 0,
  };

  const frontier = new MinHeap<SearchNode>((a, b) => a.g - b.g || a.seq - b.seq);
  frontier.push(root);
  const bestG = new Map<string, number>([[root.stateKey, 0]]);
  const closed = new Set<string>();

  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let maxFrontierSize = 1;

  while (frontier.size > 0) {
    if (nodesExpanded >= maxExpansions) {
      return buildResult({
        algorithm: "ucs",
        requestedAlgorithm,
        goalNode: null,
        terminationReason: "expansion_limit",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    const current = frontier.pop()!;
    if (closed.has(current.stateKey)) continue;
    closed.add(current.stateKey);

    if (problem.isGoal(current.state)) {
      recordTrace(exploredTrace, current, true);
      return buildResult({
        algorithm: "ucs",
        requestedAlgorithm,
        goalNode: current,
        terminationReason: "goal_reached",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    recordTrace(exploredTrace, current, false);
    nodesExpanded++;
    for (const next of getSuccessors(current, problem, seqCounter)) {
      if (closed.has(next.stateKey)) continue;
      const prevBest = bestG.get(next.stateKey);
      if (prevBest !== undefined && next.g >= prevBest) continue;

      bestG.set(next.stateKey, next.g);
      nodesGenerated++;
      frontier.push(next);
    }
    maxFrontierSize = Math.max(maxFrontierSize, frontier.size);
  }

  return buildResult({
    algorithm: "ucs",
    requestedAlgorithm,
    goalNode: null,
    terminationReason: "exhausted",
    nodesExpanded,
    nodesGenerated,
    maxFrontierSize,
    startTimeNs,
    exploredTrace,
  });
}

/**
 * 4. A* (A-Star) Search
 * Expands the node with lowest f(n) = g(n) + h(n) where h(n) is admissible
 * and consistent. Optimal and typically expands far fewer nodes than UCS.
 */
export function astarSearch(problem: PlanningProblem): SearchMetrics {
  const startTimeNs = process.hrtime.bigint();
  const maxExpansions = problem.maxExpansions ?? 10_000;
  const seqCounter = { value: 1 };

  const exploredTrace: TraceNode[] = [];
  const rootH = problem.heuristic(problem.initialState);
  const root: SearchNode = {
    state: problem.initialState,
    stateKey: encodeState(problem.initialState),
    parent: null,
    operator: null,
    depth: 0,
    g: 0,
    h: rootH,
    f: rootH,
    seq: 0,
  };

  const frontier = new MinHeap<SearchNode>(
    (a, b) => a.f - b.f || a.h - b.h || a.seq - b.seq
  );
  frontier.push(root);
  const bestG = new Map<string, number>([[root.stateKey, 0]]);
  const closed = new Set<string>();

  let nodesExpanded = 0;
  let nodesGenerated = 1;
  let maxFrontierSize = 1;

  while (frontier.size > 0) {
    if (nodesExpanded >= maxExpansions) {
      return buildResult({
        algorithm: "astar",
        requestedAlgorithm: "astar",
        goalNode: null,
        terminationReason: "expansion_limit",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    const current = frontier.pop()!;
    if (closed.has(current.stateKey)) continue;
    closed.add(current.stateKey);

    if (problem.isGoal(current.state)) {
      recordTrace(exploredTrace, current, true);
      return buildResult({
        algorithm: "astar",
        requestedAlgorithm: "astar",
        goalNode: current,
        terminationReason: "goal_reached",
        nodesExpanded,
        nodesGenerated,
        maxFrontierSize,
        startTimeNs,
        exploredTrace,
      });
    }

    recordTrace(exploredTrace, current, false);
    nodesExpanded++;
    for (const next of getSuccessors(current, problem, seqCounter)) {
      if (closed.has(next.stateKey)) continue;
      const prevBest = bestG.get(next.stateKey);
      if (prevBest !== undefined && next.g >= prevBest) continue;

      bestG.set(next.stateKey, next.g);
      nodesGenerated++;
      frontier.push(next);
    }
    maxFrontierSize = Math.max(maxFrontierSize, frontier.size);
  }

  return buildResult({
    algorithm: "astar",
    requestedAlgorithm: "astar",
    goalNode: null,
    terminationReason: "exhausted",
    nodesExpanded,
    nodesGenerated,
    maxFrontierSize,
    startTimeNs,
    exploredTrace,
  });
}

export function runSearchAlgorithm(
  problem: PlanningProblem,
  algorithm: SearchAlgorithmId
): SearchMetrics {
  switch (algorithm) {
    case "bfs":
      return bfsSearch(problem);
    case "dfs":
      return dfsSearch(problem);
    case "ucs":
    case "ufs":
      return ucsSearch(problem, algorithm);
    case "astar":
      return astarSearch(problem);
  }
}

export interface AlgorithmComparisonReport {
  goalId: PlanningProblem["goalId"];
  domainName: string;
  initialStateKey: string;
  initialHeuristic: number;
  resourceLoad: PlanningProblem["resourceLoad"];
  results: {
    bfs: SearchMetrics;
    dfs: SearchMetrics;
    ucs: SearchMetrics;
    astar: SearchMetrics;
  };
  summary: {
    optimalCost: number;
    fewestSteps: number;
    astarVsUcsNodeReductionPercent: number;
  };
}

export function compareSearchAlgorithms(
  problem: PlanningProblem
): AlgorithmComparisonReport {
  const bfs = bfsSearch(problem);
  const dfs = dfsSearch(problem);
  const ucs = ucsSearch(problem, "ucs");
  const astar = astarSearch(problem);

  const optimalCost = astar.found ? astar.totalCost : ucs.totalCost;
  const fewestSteps = bfs.found ? bfs.steps : 0;
  const reduction =
    ucs.nodesExpanded > 0
      ? Number(
          (((ucs.nodesExpanded - astar.nodesExpanded) / ucs.nodesExpanded) * 100).toFixed(2)
        )
      : 0;

  return {
    goalId: problem.goalId,
    domainName: problem.domainName,
    initialStateKey: encodeState(problem.initialState),
    initialHeuristic: problem.heuristic(problem.initialState),
    resourceLoad: problem.resourceLoad,
    results: { bfs, dfs, ucs, astar },
    summary: {
      optimalCost,
      fewestSteps,
      astarVsUcsNodeReductionPercent: reduction,
    },
  };
}
