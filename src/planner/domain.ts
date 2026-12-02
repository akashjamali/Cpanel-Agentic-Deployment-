/**
 * cPanel MCP Server - Problem Formulation, Operators & Admissible Heuristic
 *
 * Formal 5-tuple (S0, A, T, G, c) modeling cPanel hosting workflows as
 * deterministic state-space search over live or simulated account state.
 *
 * @license MIT
 */

import type {
  CpanelPlanningState,
  PlanningGoalId,
  PlanningOperator,
  PlanningProblem,
  ResourceLoadContext,
} from "./types.js";

export interface GoalSpecification {
  id: PlanningGoalId;
  title: string;
  description: string;
  requiresDomain: boolean;
  requiresDocroot: boolean;
  requiresRuntime: boolean;
  requiresCode: boolean;
  requiresDeps: boolean;
  requiresDb: boolean;
  requiresEnv: boolean;
  requiresPerms: boolean;
  requiresSsl: boolean;
  requiresDns: boolean;
  requiresScheduler: boolean;
}

export const DEFAULT_RESOURCE_LOAD: ResourceLoadContext = {
  cpuPercent: 10,
  memoryPercent: 15,
  inodesUsedPercent: 16,
};

export const HIGH_LOAD_RESOURCE_CONTEXT: ResourceLoadContext = {
  cpuPercent: 85,
  memoryPercent: 82,
  inodesUsedPercent: 90,
};

export const GOAL_SPECIFICATIONS: Record<PlanningGoalId, GoalSpecification> = {
  provision_laravel: {
    id: "provision_laravel",
    title: "Production Laravel Deployment",
    description:
      "Provision subdomain/domain with /public docroot, PHP runtime, Git/archive code, MySQL DB & user, .env, 0775 permissions, DNS, AutoSSL/SSL, and scheduler cron.",
    requiresDomain: true,
    requiresDocroot: true,
    requiresRuntime: true,
    requiresCode: true,
    requiresDeps: true,
    requiresDb: true,
    requiresEnv: true,
    requiresPerms: true,
    requiresSsl: true,
    requiresDns: true,
    requiresScheduler: true,
  },
  provision_nodejs: {
    id: "provision_nodejs",
    title: "Production Node.js Passenger App",
    description:
      "Provision domain/docroot, Node.js Passenger runtime, app source & npm dependencies, .env, DNS, and HTTPS SSL.",
    requiresDomain: true,
    requiresDocroot: true,
    requiresRuntime: true,
    requiresCode: true,
    requiresDeps: true,
    requiresDb: false,
    requiresEnv: true,
    requiresPerms: false,
    requiresSsl: true,
    requiresDns: true,
    requiresScheduler: false,
  },
  provision_python: {
    id: "provision_python",
    title: "Production Python WSGI App",
    description:
      "Provision domain/docroot, Python Passenger WSGI runtime, app source & pip dependencies, .env, DNS, and HTTPS SSL.",
    requiresDomain: true,
    requiresDocroot: true,
    requiresRuntime: true,
    requiresCode: true,
    requiresDeps: true,
    requiresDb: false,
    requiresEnv: true,
    requiresPerms: false,
    requiresSsl: true,
    requiresDns: true,
    requiresScheduler: false,
  },
  provision_static_site: {
    id: "provision_static_site",
    title: "Static Website with HTTPS",
    description:
      "Provision domain, deploy static files, configure DNS, and enable SSL.",
    requiresDomain: true,
    requiresDocroot: false,
    requiresRuntime: false,
    requiresCode: true,
    requiresDeps: false,
    requiresDb: false,
    requiresEnv: false,
    requiresPerms: false,
    requiresSsl: true,
    requiresDns: true,
    requiresScheduler: false,
  },
  repair_https_and_db: {
    id: "repair_https_and_db",
    title: "Repair HTTPS, DNS, Permissions & Database",
    description:
      "Bring an existing site to healthy production state: valid docroot, DB access, .env, hardened permissions, DNS, and SSL.",
    requiresDomain: true,
    requiresDocroot: true,
    requiresRuntime: false,
    requiresCode: true,
    requiresDeps: false,
    requiresDb: true,
    requiresEnv: true,
    requiresPerms: true,
    requiresSsl: true,
    requiresDns: true,
    requiresScheduler: false,
  },
};

export function createEmptyState(): CpanelPlanningState {
  return {
    domainReady: false,
    docrootValid: false,
    runtimeConfigured: false,
    codeDeployed: "none",
    depsInstalled: false,
    dbCreated: false,
    dbUserGranted: false,
    envConfigured: false,
    permsHardened: false,
    sslMode: "none",
    dnsConfigured: false,
    schedulerActive: false,
  };
}

export function encodeState(s: CpanelPlanningState): string {
  return [
    s.domainReady ? "1" : "0",
    s.docrootValid ? "1" : "0",
    s.runtimeConfigured ? "1" : "0",
    s.codeDeployed === "none" ? "0" : s.codeDeployed === "archive" ? "1" : "2",
    s.depsInstalled ? "1" : "0",
    s.dbCreated ? "1" : "0",
    s.dbUserGranted ? "1" : "0",
    s.envConfigured ? "1" : "0",
    s.permsHardened ? "1" : "0",
    s.sslMode === "none" ? "0" : s.sslMode === "autossl" ? "1" : "2",
    s.dnsConfigured ? "1" : "0",
    s.schedulerActive ? "1" : "0",
  ].join("");
}

/**
 * Computes positive step cost incorporating server resource load (SKILL.md Rule 2).
 * Heavy I/O operations incur extra cost when CPU/RAM/inodes are elevated.
 */
export function computeOperatorCost(
  operator: PlanningOperator,
  load: ResourceLoadContext
): number {
  const highCpuOrMem = load.cpuPercent >= 80 || load.memoryPercent >= 80;
  const highInodes = load.inodesUsedPercent >= 85;
  let loadPenalty = 0;

  if (highCpuOrMem) {
    loadPenalty += operator.ioWeight * 2;
  }
  if (highInodes && operator.ioWeight >= 3) {
    loadPenalty += operator.ioWeight;
  }

  return operator.baseCost + loadPenalty;
}

/**
 * Builds the planning operators for a given goal.
 * Each operator mutates exactly one disjoint state partition so the
 * partition-based heuristic remains strictly admissible and consistent.
 */
export function buildOperators(goal: GoalSpecification): PlanningOperator[] {
  const operators: PlanningOperator[] = [
    // Partition: domain { domainReady, docrootValid }
    {
      id: "create_subdomain_standard",
      name: "Create Subdomain (Default Docroot)",
      mcpTool: "create_subdomain",
      description: "Create subdomain using cPanel's default document root",
      partition: "domain",
      baseCost: 2,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => !s.domainReady,
      apply: (s) => ({ ...s, domainReady: true }),
    },
    {
      id: "create_subdomain_custom_docroot",
      name: "Create Subdomain with /public Docroot",
      mcpTool: "create_subdomain",
      description: "Create subdomain directly mapped to secure /public document root",
      partition: "domain",
      baseCost: 3,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => !s.domainReady && !s.docrootValid,
      apply: (s) => ({ ...s, domainReady: true, docrootValid: true }),
    },
    {
      id: "fix_document_root",
      name: "Point Docroot to /public",
      mcpTool: "create_subdomain",
      description: "Update domain document root to secure /public subfolder",
      partition: "domain",
      baseCost: 2,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.domainReady && !s.docrootValid,
      apply: (s) => ({ ...s, docrootValid: true }),
    },

    // Partition: runtime { runtimeConfigured }
    {
      id: "configure_runtime",
      name: "Configure Language Runtime (PHP / Passenger)",
      mcpTool: goal.id === "provision_laravel" ? "set_php_version_for_domain" : "register_passenger_app",
      description: "Assign target PHP version or register Node.js/Python Passenger application",
      partition: "runtime",
      baseCost: 2,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.domainReady && !s.runtimeConfigured,
      apply: (s) => ({ ...s, runtimeConfigured: true }),
    },

    // Partition: code { codeDeployed, depsInstalled }
    {
      id: "connect_github_repo",
      name: "Clone & Deploy via GitHub",
      mcpTool: "connect_github_repo",
      description: "Connect GitHub repository via cPanel Git Version Control",
      partition: "code",
      baseCost: 3,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.codeDeployed === "none",
      apply: (s) => ({ ...s, codeDeployed: "git" }),
    },
    {
      id: "upload_bundle_archive",
      name: "Upload & Extract Full Archive Bundle",
      mcpTool: "extract_archive",
      description: "Upload compressed bundle with pre-bundled dependencies and extract on server (high I/O, single step)",
      partition: "code",
      baseCost: 12,
      ioWeight: 6,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.codeDeployed === "none",
      apply: (s) => ({ ...s, codeDeployed: "archive", depsInstalled: true }),
    },
    {
      id: "install_dependencies",
      name: "Install Runtime Dependencies",
      mcpTool: goal.id === "provision_python" ? "run_pip_install" : "run_npm_install",
      description: "Install application dependencies cleanly on cPanel",
      partition: "code",
      baseCost: 3,
      ioWeight: 2,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.codeDeployed !== "none" && !s.depsInstalled,
      apply: (s) => ({ ...s, depsInstalled: true }),
    },

    // Partition: database { dbCreated, dbUserGranted }
    {
      id: "create_mysql_database",
      name: "Create MySQL Database",
      mcpTool: "create_mysql_database",
      description: "Create isolated MySQL database for application",
      partition: "database",
      baseCost: 2,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => !s.dbCreated,
      apply: (s) => ({ ...s, dbCreated: true }),
    },
    {
      id: "create_mysql_user_and_grant",
      name: "Create DB User & Grant Privileges",
      mcpTool: "set_mysql_privileges",
      description: "Create dedicated MySQL user and assign database privileges",
      partition: "database",
      baseCost: 2,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.dbCreated && !s.dbUserGranted,
      apply: (s) => ({ ...s, dbUserGranted: true }),
    },
    {
      id: "provision_managed_db_bundle",
      name: "All-in-One DB & User Provisioning",
      mcpTool: "provision_full_website",
      description: "Single-step heavy database + user + grant macro",
      partition: "database",
      baseCost: 7,
      ioWeight: 3,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => !s.dbCreated && !s.dbUserGranted,
      apply: (s) => ({ ...s, dbCreated: true, dbUserGranted: true }),
    },

    // Partition: env { envConfigured }
    {
      id: "configure_env_file",
      name: "Generate Production .env",
      mcpTool: goal.id === "provision_nodejs"
        ? "configure_nodejs_env"
        : goal.id === "provision_python"
          ? "configure_python_env"
          : "create_file",
      description: "Write production .env file with secrets and runtime settings",
      partition: "env",
      baseCost: 1,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: true,
      preconditions: (s) =>
        s.codeDeployed !== "none" &&
        (!goal.requiresDb || s.dbUserGranted) &&
        !s.envConfigured,
      apply: (s) => ({ ...s, envConfigured: true }),
    },

    // Partition: security { permsHardened }
    {
      id: "harden_permissions_0775",
      name: "Harden Storage Permissions (0775)",
      mcpTool: "change_permissions",
      description: "Set safe 0775 permissions on writable folders (rejecting 0777)",
      partition: "security",
      baseCost: 1,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.codeDeployed !== "none" && !s.permsHardened,
      apply: (s) => ({ ...s, permsHardened: true }),
    },

    // Partition: dns { dnsConfigured }
    {
      id: "configure_dns_records",
      name: "Configure Domain DNS Records",
      mcpTool: "add_dns_record",
      description: "Ensure A/CNAME/TXT DNS records resolve to cPanel host",
      partition: "dns",
      baseCost: 2,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => !s.dnsConfigured,
      apply: (s) => ({ ...s, dnsConfigured: true }),
    },

    // Partition: ssl { sslMode }
    {
      id: "trigger_autossl",
      name: "Enable Free AutoSSL",
      mcpTool: "trigger_autossl",
      description: "Issue/renew AutoSSL certificate once domain & DNS are ready",
      partition: "ssl",
      baseCost: 2,
      ioWeight: 0,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.domainReady && s.dnsConfigured && s.sslMode === "none",
      apply: (s) => ({ ...s, sslMode: "autossl" }),
    },
    {
      id: "install_custom_ssl",
      name: "Install Custom PEM SSL Certificate",
      mcpTool: "install_ssl_certificate",
      description: "Manually upload and install custom SSL cert/key (higher operational cost)",
      partition: "ssl",
      baseCost: 7,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: true,
      preconditions: (s) => s.domainReady && s.sslMode === "none",
      apply: (s) => ({ ...s, sslMode: "custom" }),
    },

    // Partition: scheduler { schedulerActive }
    {
      id: "setup_scheduler_cron",
      name: "Register Scheduler Cron Job",
      mcpTool: "create_cron_job",
      description: "Register automated periodic cron job for app maintenance/scheduler",
      partition: "scheduler",
      baseCost: 1,
      ioWeight: 1,
      readOnly: false,
      requiresConfirmation: false,
      preconditions: (s) => s.codeDeployed !== "none" && !s.schedulerActive,
      apply: (s) => ({ ...s, schedulerActive: true }),
    },
  ];

  return operators;
}

export function isGoalSatisfied(
  state: CpanelPlanningState,
  goal: GoalSpecification
): boolean {
  if (goal.requiresDomain && !state.domainReady) return false;
  if (goal.requiresDocroot && !state.docrootValid) return false;
  if (goal.requiresRuntime && !state.runtimeConfigured) return false;
  if (goal.requiresCode && state.codeDeployed === "none") return false;
  if (goal.requiresDeps && !state.depsInstalled) return false;
  if (goal.requiresDb && (!state.dbCreated || !state.dbUserGranted)) return false;
  if (goal.requiresEnv && !state.envConfigured) return false;
  if (goal.requiresPerms && !state.permsHardened) return false;
  if (goal.requiresSsl && state.sslMode === "none") return false;
  if (goal.requiresDns && !state.dnsConfigured) return false;
  if (goal.requiresScheduler && !state.schedulerActive) return false;
  return true;
}

/**
 * Admissible and consistent heuristic h(s):
 * Sums the exact minimum remaining cost across disjoint state partitions.
 * Because every operator modifies only one partition and cannot reduce the
 * minimum cost of other partitions, h(s) <= c(s, a, s') + h(s') holds universally.
 */
export function buildAdmissibleHeuristic(
  goal: GoalSpecification,
  operators: PlanningOperator[],
  load: ResourceLoadContext
): (state: CpanelPlanningState) => number {
  const costOf = (id: string): number => {
    const op = operators.find((o) => o.id === id);
    return op ? computeOperatorCost(op, load) : 0;
  };

  const cSubStd = costOf("create_subdomain_standard");
  const cSubCustom = costOf("create_subdomain_custom_docroot");
  const cFixDocroot = costOf("fix_document_root");
  const cRuntime = costOf("configure_runtime");
  const cGit = costOf("connect_github_repo");
  const cArchive = costOf("upload_bundle_archive");
  const cDeps = costOf("install_dependencies");
  const cDbCreate = costOf("create_mysql_database");
  const cDbGrant = costOf("create_mysql_user_and_grant");
  const cDbBundle = costOf("provision_managed_db_bundle");
  const cEnv = costOf("configure_env_file");
  const cPerms = costOf("harden_permissions_0775");
  const cDns = costOf("configure_dns_records");
  const cAutoSsl = costOf("trigger_autossl");
  const cCustomSsl = costOf("install_custom_ssl");
  const cCron = costOf("setup_scheduler_cron");

  return (s: CpanelPlanningState): number => {
    let h = 0;

    // 1. Domain partition
    if (goal.requiresDomain || goal.requiresDocroot) {
      if (!s.domainReady && !s.docrootValid) {
        if (goal.requiresDocroot) {
          h += Math.min(cSubCustom, cSubStd + cFixDocroot);
        } else if (goal.requiresDomain) {
          h += Math.min(cSubStd, cSubCustom);
        }
      } else if (!s.domainReady && s.docrootValid) {
        if (goal.requiresDomain) {
          h += cSubStd;
        }
      } else if (s.domainReady && !s.docrootValid) {
        if (goal.requiresDocroot) {
          h += cFixDocroot;
        }
      }
    }

    // 2. Runtime partition
    if (goal.requiresRuntime && !s.runtimeConfigured) {
      h += cRuntime;
    }

    // 3. Code & Deps partition
    if (goal.requiresCode || goal.requiresDeps) {
      const needCode = goal.requiresCode && s.codeDeployed === "none";
      const needDeps = goal.requiresDeps && !s.depsInstalled;
      if (needCode && needDeps) {
        h += Math.min(cArchive, cGit + cDeps);
      } else if (needCode) {
        h += Math.min(cGit, cArchive);
      } else if (needDeps) {
        h += cDeps;
      }
    }

    // 4. Database partition
    if (goal.requiresDb) {
      if (!s.dbCreated && !s.dbUserGranted) {
        h += Math.min(cDbBundle, cDbCreate + cDbGrant);
      } else if (s.dbCreated && !s.dbUserGranted) {
        h += cDbGrant;
      } else if (!s.dbCreated && s.dbUserGranted) {
        h += cDbCreate;
      }
    }

    // 5. Env partition
    if (goal.requiresEnv && !s.envConfigured) {
      h += cEnv;
    }

    // 6. Security partition
    if (goal.requiresPerms && !s.permsHardened) {
      h += cPerms;
    }

    // 7. DNS partition
    if (goal.requiresDns && !s.dnsConfigured) {
      h += cDns;
    }

    // 8. SSL partition
    if (goal.requiresSsl && s.sslMode === "none") {
      h += Math.min(cAutoSsl, cCustomSsl);
    }

    // 9. Scheduler partition
    if (goal.requiresScheduler && !s.schedulerActive) {
      h += cCron;
    }

    return h;
  };
}

export function createPlanningProblem(options: {
  goalId: PlanningGoalId;
  domainName: string;
  initialState?: CpanelPlanningState;
  resourceLoad?: ResourceLoadContext;
  maxDepth?: number;
  maxExpansions?: number;
}): PlanningProblem {
  const goal = GOAL_SPECIFICATIONS[options.goalId];
  const initialState = options.initialState ?? createEmptyState();
  const resourceLoad = options.resourceLoad ?? DEFAULT_RESOURCE_LOAD;
  const operators = buildOperators(goal);
  const heuristic = buildAdmissibleHeuristic(goal, operators, resourceLoad);

  return {
    goalId: options.goalId,
    domainName: options.domainName,
    initialState,
    resourceLoad,
    operators,
    isGoal: (s) => isGoalSatisfied(s, goal),
    heuristic,
    stepCost: (op) => computeOperatorCost(op, resourceLoad),
    maxDepth: options.maxDepth ?? 30,
    maxExpansions: options.maxExpansions ?? 10_000,
  };
}
