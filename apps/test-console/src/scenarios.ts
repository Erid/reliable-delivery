import type { BookingRequest, DeviceMode } from "@reliable-delivery/shared/api"

export type Scenario = {
  name: string
  mode: DeviceMode
  /** The bookings to send, all at the same time. */
  bookings: () => BookingRequest[]
  whatToExpect: string
}

const GUESTS = ["ana@example.com", "luis@example.com", "eva@example.com"]

export const scenarios: Scenario[] = [
  {
    name: "Normal",
    mode: "online",
    bookings: () => [newBooking()],
    whatToExpect:
      "The booking is delivered at once. The code appears in the guest's inbox, but not in the answer to the booking.",
  },
  {
    name: "Guest offline",
    mode: "offline",
    bookings: () => [newBooking()],
    whatToExpect:
      "The server keeps trying and waits longer each time. After five attempts, about 30 seconds, it raises an alert and carries on. Switch the device to Online, and the confirmation arrives with the next attempt.",
  },
  {
    name: "Lost acknowledgement",
    mode: "lose-ack",
    bookings: () => [newBooking()],
    whatToExpect:
      "The guest has the confirmation, but the server doesn't know and sends it again. The guest still sees it once. Switch the device to Online to finish, or first stop pnpm dev with Ctrl+C and start it again: neither side forgets.",
  },
  {
    name: "Same booking twice",
    mode: "online",
    bookings: () => {
      const booking = newBooking()
      return [booking, booking]
    },
    whatToExpect:
      "Two identical requests at the same time. One creates the booking (201), the other gets its status (200). There is one code and one confirmation.",
  },
  {
    name: "Ten at once",
    mode: "online",
    bookings: () => Array.from({ length: 10 }, newBooking),
    whatToExpect: "Ten bookings at the same time get ten different codes.",
  },
]

/** An id that hasn't been used, so that running a scenario again is a new booking. */
export function newBooking(): BookingRequest {
  const id = crypto.randomUUID().slice(0, 6).toUpperCase()
  const guest = GUESTS[Math.floor(Math.random() * GUESTS.length)] ?? "ana@example.com"
  return { reservationId: `R-${id}`, guest }
}
