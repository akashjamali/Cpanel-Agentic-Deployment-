import { ArrowRight, Pause, Play, RotateCcw, StepForward } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ALGO_TABS = [
  { id: "bfs", label: "BFS (Fewest Steps)", heading: "Breadth-First Search Expansion" },
  { id: "dfs", label: "DFS (Depth-Bounded)", heading: "Depth-First Search Expansion" },
  { id: "ucs", label: "UCS / UFS (Min Cost)", heading: "Uniform Cost Search Expansion" },
  { id: "astar", label: "A* Search (Optimal + Informed)", heading: "A* Search Expansion (f = g + h)" },
];

export function SearchGraphCard({
  activeAlgo,
  onAlgoChange,
  metrics,
  initialStateKey,
  initialHeuristic,
  visibleTraceCount,
  playing,
  onTogglePlay,
  onStepForward,
  onReset,
}) {
  const currentTab = ALGO_TABS.find((t) => t.id === activeAlgo) || ALGO_TABS[3];
  const trace = metrics?.exploredTrace ?? [];
  const planKeys = new Set(metrics?.plan?.map((p) => p.resultingStateKey) ?? []);
  const shownTrace = trace.slice(0, Math.max(1, visibleTraceCount));

  // Build compact visual chain: S0 + key transitions along active trace / plan
  const pathNodes = [
    {
      title: "S0 / INITIAL",
      stateKey: initialStateKey,
      g: 0,
      h: initialHeuristic,
      f: initialHeuristic,
      status: "start",
      edgeLabel: null,
    },
    ...(metrics?.plan ?? []).map((step, idx) => ({
      title:
        idx === (metrics?.plan?.length ?? 0) - 1
          ? "GOAL REACHED"
          : `STEP ${String(step.stepNumber).padStart(2, "0")}`,
      stateKey: step.resultingStateKey,
      g: step.cumulativeCost,
      h: step.heuristicAfter,
      f: step.cumulativeCost + step.heuristicAfter,
      status: idx === (metrics?.plan?.length ?? 0) - 1 ? "goal" : "path",
      edgeLabel: step.mcpTool,
    })),
  ];

  // Show up to 2 pruned/explored non-plan branches discovered during search
  const prunedBranches = shownTrace
    .filter((n) => n.parentKey && !planKeys.has(n.stateKey) && !n.isGoal)
    .slice(0, 2);

  const activeStepCap = Math.min(
    pathNodes.length,
    Math.max(1, Math.ceil((visibleTraceCount / Math.max(1, trace.length)) * pathNodes.length))
  );

  return (
    <Card className="gap-4 py-6 shadow-none">
      <CardHeader className="flex flex-col gap-3 px-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
            02 / STATE-SPACE GRAPH &amp; SEARCH TRACE
          </CardDescription>
          <CardTitle className="text-xl font-semibold">{currentTab.heading}</CardTitle>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="xs" onClick={onTogglePlay} className="border border-border">
            {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {playing ? "Pause" : "Play"}
          </Button>
          <Button variant="secondary" size="xs" onClick={onStepForward} className="border border-border">
            <StepForward className="h-3 w-3" />
            Step Forward
          </Button>
          <Button variant="secondary" size="xs" onClick={onReset} className="border border-border">
            <RotateCcw className="h-3 w-3" />
            Reset
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 px-6">
        <Tabs value={activeAlgo} onValueChange={onAlgoChange}>
          <TabsList className="grid h-auto w-full grid-cols-2 border border-border bg-muted p-0 md:grid-cols-4">
            {ALGO_TABS.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="h-9 border-b border-r border-border px-3 text-xs last:border-r-0 md:border-b-0 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {ALGO_TABS.map((tab) => (
            <TabsContent key={tab.id} value={tab.id} className="mt-4">
              <div className="border border-border bg-background p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-mono">
                    Trace: {Math.min(visibleTraceCount, trace.length)} / {trace.length} recorded nodes
                    ({metrics?.nodesExpanded ?? 0} total expanded)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="border-foreground text-foreground font-mono text-[10px]">
                      ACTIVE PATH
                    </Badge>
                    <Badge variant="outline" className="border-muted-foreground text-muted-foreground font-mono text-[10px]">
                      EXPLORED / PRUNED
                    </Badge>
                    <Badge variant="default" className="font-mono text-[10px]">
                      GOAL
                    </Badge>
                  </div>
                </div>

                {/* Responsive horizontal / wrapping path chain */}
                <div className="flex flex-wrap items-center gap-2">
                  {pathNodes.slice(0, activeStepCap).map((node, idx) => {
                    const borderClass =
                      node.status === "goal"
                        ? "border-2 border-foreground bg-accent"
                        : node.status === "start"
                          ? "border-2 border-foreground bg-muted"
                          : "border border-foreground bg-card";
                    return (
                      <div key={`${node.stateKey}-${idx}`} className="flex items-center gap-2">
                        {node.edgeLabel && (
                          <div className="flex items-center gap-1 text-muted-foreground">
                            <span className="font-mono text-[10px]">{node.edgeLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5 text-primary" />
                          </div>
                        )}
                        <Card
                          className={`w-[168px] gap-1 p-2.5 shadow-none ${borderClass}`}
                        >
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {node.title}
                          </span>
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {node.stateKey}
                          </span>
                          <span className="font-mono text-[11px] text-primary">
                            g={node.g} h={node.h} f={node.f}
                          </span>
                        </Card>
                      </div>
                    );
                  })}
                </div>

                {prunedBranches.length > 0 && (
                  <div className="mt-4 border-t border-border pt-3">
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      ALTERNATE / PRUNED BRANCHES EXPLORED
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {prunedBranches.map((branch) => (
                        <Card
                          key={`${branch.order}-${branch.stateKey}`}
                          className="w-[186px] gap-1 border border-border bg-muted p-2.5 shadow-none"
                        >
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            EXPLORED #{branch.order} · {branch.operatorId}
                          </span>
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {branch.stateKey}
                          </span>
                          <span className="font-mono text-[11px] text-primary">
                            g={branch.g} h={branch.h} f={branch.f}
                          </span>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </CardContent>
    </Card>
  );
}
