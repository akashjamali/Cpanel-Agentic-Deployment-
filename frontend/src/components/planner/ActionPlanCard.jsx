import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function ActionPlanCard({ metrics, activeAlgo }) {
  const plan = metrics?.plan ?? [];
  const label = activeAlgo === "ucs" ? "UCS (UFS)" : activeAlgo === "astar" ? "A*" : activeAlgo.toUpperCase();

  return (
    <Card className="gap-4 py-6 shadow-none">
      <CardHeader className="gap-1 px-6">
        <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
          04 / ACTION PLAN &amp; STATE TRANSITIONS
        </CardDescription>
        <CardTitle className="text-xl font-semibold">
          {label} Plan Sequence ({metrics?.steps ?? 0} Steps, Total Cost {metrics?.totalCost ?? 0})
        </CardTitle>
      </CardHeader>

      <CardContent className="px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">STEP</TableHead>
              <TableHead>OPERATOR ACTION</TableHead>
              <TableHead>MCP TOOL</TableHead>
              <TableHead className="w-16">COST</TableHead>
              <TableHead className="w-16">g(n)</TableHead>
              <TableHead className="w-16">h(n)</TableHead>
              <TableHead>STATE KEY</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plan.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-xs text-muted-foreground">
                  {metrics?.found
                    ? "Goal is already satisfied by Initial State S0 (0 steps required)."
                    : `No plan found (${metrics?.terminationReason ?? "not run"}).`}
                </TableCell>
              </TableRow>
            ) : (
              plan.map((step) => (
                <TableRow key={`${step.stepNumber}-${step.operatorId}`}>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {String(step.stepNumber).padStart(2, "0")}
                  </TableCell>
                  <TableCell className="text-sm text-foreground">{step.actionName}</TableCell>
                  <TableCell>
                    <Badge
                      variant="accent"
                      className="font-mono text-xs font-normal lowercase"
                    >
                      {step.mcpTool}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{step.cost}</TableCell>
                  <TableCell className="font-mono text-xs">{step.cumulativeCost}</TableCell>
                  <TableCell className="font-mono text-xs text-primary">
                    {step.heuristicAfter}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {step.resultingStateKey}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
