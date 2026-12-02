import { GitBranch, Moon, Sun } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function TopBar({
  goals,
  goalId,
  onGoalChange,
  domain,
  onDomainChange,
  onObserveLive,
  onCompareAll,
  observing,
  comparing,
  dark,
  onToggleTheme,
  cpanelSummary,
  liveMode,
}) {
  return (
    <header className="bg-background">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6 lg:px-16">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center bg-primary text-primary-foreground">
            <GitBranch className="h-4 w-4" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            Agentic Deployment
          </h1>
          <Badge variant="accent" className="text-[11px] font-semibold uppercase tracking-wider">
            DRY-RUN SAFE
          </Badge>
          <Badge
            variant={liveMode ? "default" : "outline"}
            className="font-mono text-[11px] uppercase tracking-wider"
          >
            {liveMode
              ? `LIVE OBSERVED`
              : cpanelSummary?.configured
                ? "OFFLINE / READY"
                : "OFFLINE / PRESET"}
          </Badge>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Select value={goalId} onValueChange={onGoalChange}>
            <SelectTrigger className="h-9 w-full bg-background sm:w-[210px]" aria-label="Select goal">
              <SelectValue placeholder="Goal: Laravel" />
            </SelectTrigger>
            <SelectContent>
              {goals.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            value={domain}
            onChange={(e) => onDomainChange(e.target.value)}
            placeholder="app.example.com"
            aria-label="Target domain"
            className="h-9 w-full bg-background font-mono text-xs sm:w-[170px]"
          />

          <Button
            variant="secondary"
            size="default"
            onClick={onObserveLive}
            disabled={observing || comparing}
            className="border border-border"
          >
            {observing ? "Observing..." : "Observe Live"}
          </Button>

          <Button
            size="default"
            onClick={onCompareAll}
            disabled={comparing || observing}
          >
            {comparing ? "Running..." : "Compare All 4"}
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={onToggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            title={dark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </header>
  );
}
