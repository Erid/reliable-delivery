import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { Exchange } from "../api.ts"

export function LastRequests({ exchanges }: { exchanges: Exchange[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Last requests</h2>
        </CardTitle>
        <CardDescription>What this page sent for your last action, and the answers</CardDescription>
      </CardHeader>
      <CardContent>
        {exchanges.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing sent yet.</p>
        ) : (
          <ol className="flex flex-col gap-2 font-mono text-xs">
            {exchanges.map(({ side, request, status, answer }, index) => (
              <li key={index} className="break-all">
                <span className="text-muted-foreground">
                  {side}: {request}
                </span>
                <br />
                {status} {answer}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
