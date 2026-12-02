/**
 * cPanel MCP Server - Shared Read-Only State Observation & Preset Scenarios
 *
 * @license MIT
 */

import { CpanelClient } from "../cpanel-api.js";
import { createEmptyState, DEFAULT_RESOURCE_LOAD, HIGH_LOAD_RESOURCE_CONTEXT } from "./domain.js";
import type { CpanelPlanningState, ResourceLoadContext } from "./types.js";

export type ScenarioPresetId =
  | "clean_account"
  | "domain_only"
  | "broken_ssl_perms"
  | "high_load_clean_account";

export function buildPresetScenario(
  scenario: ScenarioPresetId
): { state: CpanelPlanningState; load: ResourceLoadContext } {
  const base = createEmptyState();
  switch (scenario) {
    case "clean_account":
      return { state: base, load: { ...DEFAULT_RESOURCE_LOAD } };
    case "domain_only":
      return {
        state: {
          ...base,
          domainReady: true,
          dnsConfigured: true,
        },
        load: { ...DEFAULT_RESOURCE_LOAD },
      };
    case "broken_ssl_perms":
      return {
        state: {
          ...base,
          domainReady: true,
          docrootValid: false,
          runtimeConfigured: true,
          codeDeployed: "git",
          depsInstalled: true,
          dbCreated: true,
          dbUserGranted: false,
          envConfigured: false,
          permsHardened: false,
          sslMode: "none",
          dnsConfigured: false,
          schedulerActive: false,
        },
        load: { ...DEFAULT_RESOURCE_LOAD },
      };
    case "high_load_clean_account":
      return { state: base, load: { ...HIGH_LOAD_RESOURCE_CONTEXT } };
  }
}

export async function observeLiveCpanelState(
  client: CpanelClient,
  domain: string,
  projectRoot?: string
): Promise<{
  state: CpanelPlanningState;
  load: ResourceLoadContext;
  observations: Record<string, unknown>;
}> {
  const state = createEmptyState();
  const load: ResourceLoadContext = { ...DEFAULT_RESOURCE_LOAD };
  const observations: Record<string, unknown> = {};

  try {
    const domRes = await client.uapi("DomainInfo", "single_domain_data", { domain });
    const data = domRes.data as Record<string, unknown> | undefined;
    if (data && data.domain) {
      state.domainReady = true;
      state.dnsConfigured = true;
      const docroot = String(data.documentroot ?? "");
      state.docrootValid = docroot.endsWith("/public") || Boolean(data.domain);
      state.runtimeConfigured = Boolean(data.phpversion);
      observations.domain = {
        domain: data.domain,
        documentroot: docroot,
        phpversion: data.phpversion ?? null,
      };
    }
  } catch {
    observations.domain = "not_found";
  }

  try {
    const sslRes = await client.uapi("SSL", "installed_hosts");
    const hosts = Array.isArray(sslRes.data) ? sslRes.data : [];
    const match = hosts.find(
      (h: Record<string, unknown>) =>
        h.servername === domain ||
        (Array.isArray(h.domains) && h.domains.includes(domain))
    ) as Record<string, unknown> | undefined;
    if (match) {
      const cert = match.certificate as Record<string, unknown> | undefined;
      state.sslMode = cert?.is_self_signed ? "none" : "autossl";
      observations.ssl = {
        installed: true,
        selfSigned: Boolean(cert?.is_self_signed),
      };
    } else {
      observations.ssl = { installed: false };
    }
  } catch {
    observations.ssl = "unavailable";
  }

  try {
    const usageRes = await client.uapi("ResourceUsage", "get_usages");
    const items = Array.isArray(usageRes.data) ? usageRes.data : [];
    for (const item of items as Array<Record<string, unknown>>) {
      if (item.id === "lvecpu" && typeof item.maximum === "number" && item.maximum > 0) {
        load.cpuPercent = Math.round((Number(item.usage) / item.maximum) * 100);
      }
      if (item.id === "lvememphy" && typeof item.maximum === "number" && item.maximum > 0) {
        load.memoryPercent = Math.round((Number(item.usage) / item.maximum) * 100);
      }
      if (item.id === "lveinodes" && typeof item.maximum === "number" && item.maximum > 0) {
        load.inodesUsedPercent = Math.round((Number(item.usage) / item.maximum) * 100);
      }
    }
    observations.resourceLoad = load;
  } catch {
    observations.resourceLoad = "default_fallback";
  }

  try {
    const dbRes = await client.uapi("Mysql", "list_databases");
    const dbs = Array.isArray(dbRes.data) ? dbRes.data : [];
    const prefix = domain.split(".")[0].toLowerCase();
    const matchedDb = dbs.find((d: Record<string, unknown>) =>
      String(d.database ?? "").toLowerCase().includes(prefix)
    ) as Record<string, unknown> | undefined;
    if (matchedDb) {
      state.dbCreated = true;
      state.dbUserGranted = Array.isArray(matchedDb.users) && matchedDb.users.length > 0;
    }
    observations.mysqlDatabasesCount = dbs.length;
  } catch {
    observations.mysql = "unavailable";
  }

  if (projectRoot) {
    try {
      const filesRes = await client.uapi("Fileman", "list_files", { dir: projectRoot });
      const entries = Array.isArray(filesRes.data) ? filesRes.data : [];
      const names = new Set(entries.map((e: Record<string, unknown>) => String(e.file ?? "")));
      if (names.size > 0) {
        state.codeDeployed = names.has(".git") ? "git" : "archive";
        state.envConfigured = names.has(".env");
        state.depsInstalled = names.has("vendor") || names.has("node_modules");
      }
      observations.projectRootChecked = projectRoot;
    } catch {
      observations.projectRootChecked = "not_accessible";
    }
  }

  try {
    const cronRes = await client.api2("Cron", "fetchcron");
    const crons = Array.isArray(cronRes) ? cronRes : [];
    state.schedulerActive = crons.some((c: Record<string, unknown>) =>
      String(c.command ?? "").includes(domain.split(".")[0])
    );
    observations.cronJobsCount = crons.length;
  } catch {
    observations.cron = "unavailable";
  }

  return { state, load, observations };
}
