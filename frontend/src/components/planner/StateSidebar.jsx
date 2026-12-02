import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const BOOLEAN_STATE_FIELDS = [
  { key: "domainReady", label: "domainReady" },
  { key: "docrootValid", label: "docrootValid" },
  { key: "runtimeConfigured", label: "runtimeConfigured" },
  { key: "depsInstalled", label: "depsInstalled" },
  { key: "dbCreated", label: "dbCreated" },
  { key: "dbUserGranted", label: "dbUserGranted" },
  { key: "envConfigured", label: "envConfigured" },
  { key: "permsHardened", label: "permsHardened" },
  { key: "dnsConfigured", label: "dnsConfigured" },
  { key: "schedulerActive", label: "schedulerActive" },
];

const PRESET_SCENARIOS = [
  { id: "clean_account", label: "Clean Account (S0 = all 0)" },
  { id: "domain_only", label: "Domain + DNS Ready" },
  { id: "broken_ssl_perms", label: "Broken SSL & Perms" },
  { id: "high_load_clean_account", label: "High Load Clean Account" },
];

export function StateSidebar({
  state,
  highLoad,
  presetId,
  onSelectPreset,
  stateKey,
  heuristic,
  liveDomains = [],
  domain,
  onSelectDomain,
  liveTelemetry,
  onToggleBool,
  onEnumChange,
  onToggleHighLoad,
}) {
  return (
    <Card className="gap-4 bg-sidebar py-6 text-sidebar-foreground border-sidebar-border shadow-none">
      <CardHeader className="gap-1 px-6">
        <CardDescription className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          01 / PROBLEM FORMULATION
        </CardDescription>
        <CardTitle className="text-xl font-semibold text-sidebar-foreground">
          Initial State S0
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4 px-6">
        <div className="space-y-1.5">
          <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            PRESET SCENARIO
          </Label>
          <Select value={presetId} onValueChange={onSelectPreset}>
            <SelectTrigger className="h-8 w-full bg-background font-mono text-xs" aria-label="Preset scenario">
              <SelectValue placeholder="Clean Account (S0 = all 0)" />
            </SelectTrigger>
            <SelectContent>
              {PRESET_SCENARIOS.map((p) => (
                <SelectItem key={p.id} value={p.id} className="font-mono text-xs">
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {liveDomains.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              LIVE CPANEL DOMAIN
            </Label>
            <Select value={liveDomains.includes(domain) ? domain : ""} onValueChange={onSelectDomain}>
              <SelectTrigger className="h-8 w-full bg-background font-mono text-xs">
                <SelectValue placeholder={domain} />
              </SelectTrigger>
              <SelectContent>
                {liveDomains.map((d) => (
                  <SelectItem key={d} value={d} className="font-mono text-xs">
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="border border-sidebar-border divide-y divide-sidebar-border">
          {BOOLEAN_STATE_FIELDS.slice(0, 3).map((field) => {
            const checked = Boolean(state[field.key]);
            return (
              <div
                key={field.key}
                className="flex items-center justify-between gap-2 bg-sidebar px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Checkbox
                    id={`state-${field.key}`}
                    checked={checked}
                    onCheckedChange={(val) => onToggleBool(field.key, Boolean(val))}
                  />
                  <Label
                    htmlFor={`state-${field.key}`}
                    className="cursor-pointer truncate text-sm font-normal text-sidebar-foreground"
                  >
                    {field.label}
                  </Label>
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {checked ? "1" : "0"}
                </span>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-2 bg-sidebar px-3 py-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <Checkbox
                id="state-codeDeployed"
                checked={state.codeDeployed !== "none"}
                onCheckedChange={(val) =>
                  onEnumChange("codeDeployed", val ? "git" : "none")
                }
              />
              <Label
                htmlFor="state-codeDeployed"
                className="cursor-pointer truncate text-sm font-normal text-sidebar-foreground"
              >
                codeDeployed
              </Label>
            </div>
            <Select
              value={state.codeDeployed}
              onValueChange={(val) => onEnumChange("codeDeployed", val)}
            >
              <SelectTrigger
                size="sm"
                className="h-6 w-[84px] border-sidebar-border bg-background px-2 font-mono text-xs"
                aria-label="Code deployment mode"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">none</SelectItem>
                <SelectItem value="git">git</SelectItem>
                <SelectItem value="archive">archive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {BOOLEAN_STATE_FIELDS.slice(3, 8).map((field) => {
            const checked = Boolean(state[field.key]);
            return (
              <div
                key={field.key}
                className="flex items-center justify-between gap-2 bg-sidebar px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Checkbox
                    id={`state-${field.key}`}
                    checked={checked}
                    onCheckedChange={(val) => onToggleBool(field.key, Boolean(val))}
                  />
                  <Label
                    htmlFor={`state-${field.key}`}
                    className="cursor-pointer truncate text-sm font-normal text-sidebar-foreground"
                  >
                    {field.label}
                  </Label>
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {checked ? "1" : "0"}
                </span>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-2 bg-sidebar px-3 py-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <Checkbox
                id="state-sslMode"
                checked={state.sslMode !== "none"}
                onCheckedChange={(val) =>
                  onEnumChange("sslMode", val ? "autossl" : "none")
                }
              />
              <Label
                htmlFor="state-sslMode"
                className="cursor-pointer truncate text-sm font-normal text-sidebar-foreground"
              >
                sslMode
              </Label>
            </div>
            <Select
              value={state.sslMode}
              onValueChange={(val) => onEnumChange("sslMode", val)}
            >
              <SelectTrigger
                size="sm"
                className="h-6 w-[84px] border-sidebar-border bg-background px-2 font-mono text-xs"
                aria-label="SSL mode"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">none</SelectItem>
                <SelectItem value="autossl">autossl</SelectItem>
                <SelectItem value="custom">custom</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {BOOLEAN_STATE_FIELDS.slice(8).map((field) => {
            const checked = Boolean(state[field.key]);
            return (
              <div
                key={field.key}
                className="flex items-center justify-between gap-2 bg-sidebar px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Checkbox
                    id={`state-${field.key}`}
                    checked={checked}
                    onCheckedChange={(val) => onToggleBool(field.key, Boolean(val))}
                  />
                  <Label
                    htmlFor={`state-${field.key}`}
                    className="cursor-pointer truncate text-sm font-normal text-sidebar-foreground"
                  >
                    {field.label}
                  </Label>
                </div>
                <span className="font-mono text-xs text-muted-foreground">
                  {checked ? "1" : "0"}
                </span>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-2 bg-sidebar px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <Switch
                id="state-highLoad"
                size="sm"
                checked={highLoad}
                onCheckedChange={onToggleHighLoad}
              />
              <Label
                htmlFor="state-highLoad"
                className="cursor-pointer truncate text-sm font-normal text-sidebar-foreground"
              >
                highLoad (&gt;=80% CPU)
              </Label>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {highLoad ? "ON" : "OFF"}
            </span>
          </div>
        </div>

        <Card className="gap-1.5 bg-muted p-3 shadow-none">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            CANONICAL ENCODING
          </span>
          <div className="font-mono text-[13px] font-semibold text-foreground">
            KEY: {stateKey}
          </div>
          <div className="font-mono text-[13px] font-semibold text-primary">
            HEURISTIC h(S0): {heuristic}
          </div>
          {liveTelemetry && (
            <div className="mt-2 border-t border-border pt-2 font-mono text-[11px] text-muted-foreground space-y-0.5">
              <div>
                CPU {liveTelemetry.load?.cpuPercent ?? 0}% · RAM {liveTelemetry.load?.memoryPercent ?? 0}% · INODES {liveTelemetry.load?.inodesUsedPercent ?? 0}%
              </div>
              {liveTelemetry.observations?.domain?.phpversion && (
                <div>
                  PHP {liveTelemetry.observations.domain.phpversion} · DBs {liveTelemetry.observations.mysqlDatabasesCount ?? 0} · CRON {liveTelemetry.observations.cronJobsCount ?? 0}
                </div>
              )}
            </div>
          )}
        </Card>
      </CardContent>
    </Card>
  );
}
