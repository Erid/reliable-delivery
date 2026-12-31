import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { scenarios, type Scenario } from "../scenarios.ts"

type ScenarioPickerProps = {
  disabled: boolean
  onRun: (scenario: Scenario) => void
}

export function ScenarioPicker({ disabled, onRun }: ScenarioPickerProps) {
  const [current, setCurrent] = useState<Scenario>()

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Scenarios</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {scenarios.map((scenario) => (
            <Button
              key={scenario.name}
              variant={scenario === current ? "default" : "outline"}
              disabled={disabled}
              onClick={() => {
                setCurrent(scenario)
                onRun(scenario)
              }}
            >
              {scenario.name}
            </Button>
          ))}
        </div>
        <p aria-live="polite" className="text-sm text-muted-foreground lg:min-h-10">
          {current?.whatToExpect ??
            "Each button sets the device's mode, makes a new booking and tells you what to look for."}
        </p>
      </CardContent>
    </Card>
  )
}
