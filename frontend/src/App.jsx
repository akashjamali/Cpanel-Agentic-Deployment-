import { useCallback, useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { TopBar } from "@/components/planner/TopBar";
import { StateSidebar } from "@/components/planner/StateSidebar";
import { SearchGraphCard } from "@/components/planner/SearchGraphCard";
import { BenchmarkCard } from "@/components/planner/BenchmarkCard";
import { ActionPlanCard } from "@/components/planner/ActionPlanCard";

const GOALS = [
  { id: "provision_laravel", label: "Goal: Laravel" },
  { id: "provision_nodejs", label: "Goal: Node.js" },
  { id: "provision_python", label: "Goal: Python" },
  { id: "provision_static_site", label: "Goal: Static Site" },
  { id: "repair_https_and_db", label: "Goal: Repair HTTPS & DB" },
];

const INITIAL_STATE = {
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

export function App() {
  const [dark, setDark] = useState(false);
  const [goalId, setGoalId] = useState("provision_laravel");
  const [domain, setDomain] = useState("example.com");
  const [state, setState] = useState(INITIAL_STATE);
  const [highLoad, setHighLoad] = useState(false);
  const [activeAlgo, setActiveAlgo] = useState("astar");
  const [report, setReport] = useState(null);
  const [observing, setObserving] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState("");
  const [visibleTraceCount, setVisibleTraceCount] = useState(999);
  const [playing, setPlaying] = useState(false);
  const [cpanelSummary, setCpanelSummary] = useState(null);
  const [liveDomains, setLiveDomains] = useState([]);
  const [liveTelemetry, setLiveTelemetry] = useState(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const observeLive = useCallback(async (targetDomain, targetGoal) => {
    setObserving(true);
    setError("");
    try {
      const params = new URLSearchParams({
        domain: targetDomain,
        goal: targetGoal,
        mode: "live",
      });
      const res = await fetch(`/api/observe?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Live observation failed");
      }
      setState(data.state);
      const isHigh =
        (data.resourceLoad?.cpuPercent ?? 0) >= 80 ||
        (data.resourceLoad?.memoryPercent ?? 0) >= 80;
      setHighLoad(isHigh);
      setLiveTelemetry({ load: data.resourceLoad, observations: data.observations });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Live observation failed");
    } finally {
      setObserving(false);
    }
  }, []);

  const runCompare = useCallback(async (nextState, nextGoal, nextDomain, nextHighLoad) => {
    setComparing(true);
    setError("");
    try {
      const res = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal: nextGoal,
          domain: nextDomain,
          state: nextState,
          highLoad: nextHighLoad,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to run comparison");
      }
      setReport(data);
      const traceLen = data.results?.[activeAlgo]?.exploredTrace?.length ?? 999;
      setVisibleTraceCount(traceLen);
      setPlaying(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}. Ensure local UI server is running via 'npm run ui'.`
          : "Planner API unavailable"
      );
    } finally {
      setComparing(false);
    }
  }, [activeAlgo]);

  // Load state-space metadata in preset/dry-run mode (no live cPanel call on mount)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/state-space?goal=${goalId}`);
        const data = await res.json();
        if (!active || !res.ok) return;
        if (data.cpanelConfigured && data.cpanelSummary) {
          setCpanelSummary(data.cpanelSummary);
        }
      } catch {
        // fallback cleanly if UI server not running
      }
    })();
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    runCompare(state, goalId, domain, highLoad);
  }, [state, goalId, highLoad]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeMetrics = report?.results?.[activeAlgo] ?? null;
  const maxTrace = activeMetrics?.exploredTrace?.length ?? 0;

  useEffect(() => {
    if (!playing) return;
    if (visibleTraceCount >= maxTrace) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      setVisibleTraceCount((c) => Math.min(maxTrace, c + 1));
    }, 350);
    return () => clearTimeout(timer);
  }, [playing, visibleTraceCount, maxTrace]);

  const handleAlgoChange = (nextAlgo) => {
    setActiveAlgo(nextAlgo);
    setPlaying(false);
    const len = report?.results?.[nextAlgo]?.exploredTrace?.length ?? 999;
    setVisibleTraceCount(len);
  };

  const handleDomainSelect = (nextDomain) => {
    setDomain(nextDomain);
    observeLive(nextDomain, goalId);
  };

  const handleTogglePlay = () => {
    if (!playing && visibleTraceCount >= maxTrace) {
      setVisibleTraceCount(1);
    }
    setPlaying((p) => !p);
  };

  const handleStepForward = () => {
    setPlaying(false);
    setVisibleTraceCount((c) => Math.min(maxTrace, c + 1));
  };

  const handleReset = () => {
    setPlaying(false);
    setVisibleTraceCount(1);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <TopBar
        goals={GOALS}
        goalId={goalId}
        onGoalChange={setGoalId}
        domain={domain}
        onDomainChange={setDomain}
        onObserveLive={() => observeLive(domain, goalId)}
        onCompareAll={() => runCompare(state, goalId, domain, highLoad)}
        observing={observing}
        comparing={comparing}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        cpanelSummary={cpanelSummary}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-16">
        {error && (
          <Card className="mb-6 border-destructive bg-card p-3 shadow-none">
            <CardContent className="p-0 font-mono text-xs text-destructive">
              {error}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[310px_minmax(0,1fr)]">
          <StateSidebar
            state={state}
            highLoad={highLoad}
            stateKey={report?.initialStateKey ?? "000000000000"}
            heuristic={report?.initialHeuristic ?? 0}
            liveDomains={liveDomains}
            domain={domain}
            onSelectDomain={handleDomainSelect}
            liveTelemetry={liveTelemetry}
            onToggleBool={(key, val) => setState((prev) => ({ ...prev, [key]: val }))}
            onEnumChange={(key, val) => setState((prev) => ({ ...prev, [key]: val }))}
            onToggleHighLoad={setHighLoad}
          />

          <div className="min-w-0 space-y-6">
            <SearchGraphCard
              activeAlgo={activeAlgo}
              onAlgoChange={handleAlgoChange}
              metrics={activeMetrics}
              initialStateKey={report?.initialStateKey ?? "000000000000"}
              initialHeuristic={report?.initialHeuristic ?? 0}
              visibleTraceCount={visibleTraceCount}
              playing={playing}
              onTogglePlay={handleTogglePlay}
              onStepForward={handleStepForward}
              onReset={handleReset}
            />

            <BenchmarkCard
              report={report}
              activeAlgo={activeAlgo}
              onSelectAlgo={handleAlgoChange}
            />

            <ActionPlanCard metrics={activeMetrics} activeAlgo={activeAlgo} />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
