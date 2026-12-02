import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const ALGO_ROWS = [
  {
    id: "bfs",
    label: "BFS",
    indicatorClass: "[&>[data-slot=progress-indicator]]:bg-chart-3",
    describe: (m, optimalCost) =>
      !m?.found ? m?.terminationReason || "Not found" : m.totalCost === optimalCost ? "Optimal & fewest" : "Fewest steps",
  },
  {
    id: "dfs",
    label: "DFS",
    indicatorClass: "[&>[data-slot=progress-indicator]]:bg-chart-4",
    describe: (m, optimalCost) =>
      !m?.found ? m?.terminationReason || "Not found" : m.totalCost === optimalCost ? "Matched optimal" : "Suboptimal path",
  },
  {
    id: "ucs",
    label: "UCS (UFS)",
    indicatorClass: "[&>[data-slot=progress-indicator]]:bg-chart-1",
    describe: (m) => (!m?.found ? m?.terminationReason || "Not found" : "Blind optimal"),
  },
  {
    id: "astar",
    label: "A* Search",
    indicatorClass: "[&>[data-slot=progress-indicator]]:bg-chart-2",
    describe: (m, _optimalCost, reduction) =>
      !m?.found ? m?.terminationReason || "Not found" : `${reduction >= 0 ? `-${reduction}%` : `+${Math.abs(reduction)}%`} vs UCS`,
  },
];

export function BenchmarkCard({ report, activeAlgo, onSelectAlgo }) {
  const results = report?.results;
  const maxExpanded = Math.max(
    1,
    ...(results ? Object.values(results).map((r) => r.nodesExpanded || 0) : [1])
  );
  const optimalCost = report?.summary?.optimalCost ?? 0;
  const reduction = report?.summary?.astarVsUcsNodeReductionPercent ?? 0;

  return (
    <Card className="gap-4 py-6 shadow-none">
      <CardHeader className="flex flex-col gap-3 px-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
            03 / ALGORITHM BENCHMARK
          </CardDescription>
          <CardTitle className="text-xl font-semibold">
            BFS vs. DFS vs. UCS (UFS) vs. A* Search
          </CardTitle>
        </div>

        <Badge variant="accent" className="font-mono text-[11px] uppercase tracking-wider">
          A* NODE REDUCTION: {reduction >= 0 ? `-${reduction}%` : `${reduction}%`} VS UCS
        </Badge>
      </CardHeader>

      <CardContent className="px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ALGORITHM</TableHead>
              <TableHead>STEPS</TableHead>
              <TableHead>TOTAL COST</TableHead>
              <TableHead>EXPANDED</TableHead>
              <TableHead className="min-w-[160px]">EXPANSION RATIO</TableHead>
              <TableHead>RESULT</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ALGO_ROWS.map((row) => {
              const m = results?.[row.id];
              const isSelected = activeAlgo === row.id;
              const isOptimal = m?.found && m.totalCost === optimalCost && (row.id === "ucs" || row.id === "astar");
              const pct = m ? Math.max(4, Math.round((m.nodesExpanded / maxExpanded) * 100)) : 0;

              return (
                <TableRow
                  key={row.id}
                  onClick={() => onSelectAlgo(row.id)}
                  className={`cursor-pointer ${
                    row.id === "astar" || isSelected ? "bg-accent/60 hover:bg-accent" : ""
                  }`}
                >
                  <TableCell className="font-semibold text-foreground">{row.label}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {m ? `${m.steps} steps` : "—"}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-primary">
                    {m ? (isOptimal ? `${m.totalCost} (Optimal)` : String(m.totalCost)) : "—"}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {m ? `${m.nodesExpanded.toLocaleString()} expanded` : "—"}
                  </TableCell>
                  <TableCell>
                    <Progress
                      value={pct}
                      className={`h-2.5 bg-muted ${row.indicatorClass}`}
                      aria-label={`${row.label} node expansion ratio`}
                    />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {row.describe(m, optimalCost, reduction)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
