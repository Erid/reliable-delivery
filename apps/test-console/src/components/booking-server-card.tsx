import type { BookingRequest, BookingSummary } from "@reliable-delivery/shared/api"
import { useState, type FormEvent } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { newBooking } from "../scenarios.ts"
import { NotRunning } from "./not-running.tsx"

type BookingServerCardProps = {
  bookings: BookingSummary[] | undefined
  unreachable: boolean
  onBook: (booking: BookingRequest) => void
  onLookUp: (code: string) => void
}

export function BookingServerCard({
  bookings,
  unreachable,
  onBook,
  onLookUp,
}: BookingServerCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Booking server</h2>
        </CardTitle>
        <CardDescription>What the server knows about each delivery</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {unreachable && <NotRunning command="pnpm start" />}
        {bookings && (
          <>
            <BookingForm onBook={onBook} />
            <BookingList bookings={bookings} />
            <LookUpForm onLookUp={onLookUp} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function BookingForm({ onBook }: Pick<BookingServerCardProps, "onBook">) {
  const [booking, setBooking] = useState(newBooking)

  function submit(event: FormEvent) {
    event.preventDefault()
    // The values stay, so pressing Book again shows what a repeated booking does.
    onBook(booking)
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <label className="flex min-w-28 flex-1 flex-col gap-1 text-sm">
        Reservation
        <Input
          value={booking.reservationId}
          onChange={(event) => setBooking({ ...booking, reservationId: event.target.value })}
        />
      </label>
      <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm">
        Guest
        <Input
          value={booking.guest}
          onChange={(event) => setBooking({ ...booking, guest: event.target.value })}
        />
      </label>
      <Button type="submit">Book</Button>
      <Button type="button" variant="outline" onClick={() => setBooking(newBooking())}>
        New id
      </Button>
    </form>
  )
}

function BookingList({ bookings }: { bookings: BookingSummary[] }) {
  if (bookings.length === 0) {
    return <p className="text-sm text-muted-foreground">No bookings yet. Run a scenario.</p>
  }
  return (
    <ul aria-label="Bookings" tabIndex={0} className="max-h-96 divide-y overflow-y-auto border-y">
      {bookings.map((booking) => (
        <li key={booking.reservationId} className="flex flex-col gap-1 py-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{booking.reservationId}</span>
            <Badge variant={booking.status === "delivered" ? "secondary" : "default"}>
              {booking.status === "delivered" ? "Delivered" : "Pending"}
            </Badge>
            {booking.alert && (
              <Badge variant={booking.alert.resolvedAt ? "secondary" : "destructive"}>
                {booking.alert.resolvedAt ? "Alert resolved" : "Alert: needs attention"}
              </Badge>
            )}
          </div>
          <p className="text-muted-foreground">{describeDelivery(booking)}</p>
        </li>
      ))}
    </ul>
  )
}

function LookUpForm({ onLookUp }: Pick<BookingServerCardProps, "onLookUp">) {
  const [code, setCode] = useState("")

  function submit(event: FormEvent) {
    event.preventDefault()
    onLookUp(code.trim())
  }

  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <label className="flex flex-1 flex-col gap-1 text-sm">
        Look up a confirmation code
        <Input value={code} onChange={(event) => setCode(event.target.value)} required />
      </label>
      <Button type="submit" variant="outline">
        Find
      </Button>
    </form>
  )
}

function describeDelivery({ deliveredAt, progress }: BookingSummary): string {
  if (deliveredAt) return `Acknowledged at ${new Date(deliveredAt).toLocaleTimeString()}`
  if (!progress?.nextAttemptAt) return "Sending the first time"
  const seconds = Math.ceil((Date.parse(progress.nextAttemptAt) - Date.now()) / 1_000)
  const next = seconds > 0 ? `next in ${seconds} s` : "sending again"
  const attempts = progress.attempts === 1 ? "1 attempt" : `${progress.attempts} attempts`
  return `${attempts}, ${next}. Last: ${progress.lastProblem}`
}
