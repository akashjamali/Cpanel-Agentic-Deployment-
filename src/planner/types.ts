/**
 * cPanel MCP Server - AI Planning State Space Types
 *
 * @license MIT
 */

export type SearchAlgorithmId = "bfs" | "dfs" | "ucs" | "ufs" | "astar";

export type PlanningGoalId =
  | "provision_laravel"
  | "provision_nodejs"
  | "provision_python"
  | "provision_static_site"
  | "repair_https_and_db";

export type CodeDeploymentMode = "none" | "archive" | "git";
export type SslMode = "none" | "autossl" | "custom";

export interface ResourceLoadContext {
  cpuPercent: number;
  memoryPercent: number;
  inodesUsedPercent: number;
}

export interface CpanelPlanningState {
  domainReady: boolean;
  docrootValid: boolean;
  runtimeConfigured: boolean;
  codeDeployed: CodeDeploymentMode;
  depsInstalled: boolean;
  dbCreated: boolean;
  dbUserGranted: boolean;
  envConfigured: boolean;
  permsHardened: boolean;
  sslMode: SslMode;
  dnsConfigured: boolean;
  schedulerActive: boolean;
}

export interface PlanningOperator {
  id: string;
  name: string;
  mcpTool: string;
  description: string;
  partition: string;
  baseCost: number;
  ioWeight: number;
  readOnly: boolean;
  requiresConfirmation: boolean;
  preconditions: (state: CpanelPlanningState) => boolean;
  apply: (state: CpanelPlanningState) => CpanelPlanningState;
}

export interface PlanningProblem {
  goalId: PlanningGoalId;
  domainName: string;
  initialState: CpanelPlanningState;
  resourceLoad: ResourceLoadContext;
  operators: PlanningOperator[];
  isGoal: (state: CpanelPlanningState) => boolean;
  heuristic: (state: CpanelPlanningState) => number;
  stepCost: (operator: PlanningOperator, state: CpanelPlanningState) => number;
  maxDepth?: number;
  maxExpansions?: number;
}

export interface PlannedStep {
  stepNumber: number;
  operatorId: string;
  actionName: string;
  mcpTool: string;
  cost: number;
  cumulativeCost: number;
  heuristicAfter: number;
  requiresConfirmation: boolean;
  resultingStateKey: string;
}

export interface TraceNode {
  order: number;
  stateKey: string;
  parentKey: string | null;
  operatorId: string | null;
  actionName: string | null;
  depth: number;
  g: number;
  h: number;
  f: number;
  isGoal: boolean;
}

export interface SearchMetrics {
  algorithm: "bfs" | "dfs" | "ucs" | "astar";
  requestedAlgorithm: SearchAlgorithmId;
  found: boolean;
  terminationReason: "goal_reached" | "exhausted" | "depth_limit" | "expansion_limit";
  steps: number;
  totalCost: number;
  nodesExpanded: number;
  nodesGenerated: number;
  maxFrontierSize: number;
  durationMs: number;
  plan: PlannedStep[];
  finalState: CpanelPlanningState | null;
  exploredTrace: TraceNode[];
}
