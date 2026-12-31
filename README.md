# Reliable delivery

A small service that gives each booking a unique five-character confirmation code and delivers it to the guest. It keeps sending until the guest's device acknowledges the confirmation, through lost messages, offline devices and restarts, and the guest sees it only once.

```
caller ── POST /bookings ──▶ server ── save booking (pending) ──▶ data/bookings.json
                               │ 201, without the code
                               ▼
                       delivery loop ── POST /confirmations ──▶ guest simulator
                               ▲                                 │ 1. save in data/guest-inbox.json
                               │ reads deliveredAt               │ 2. reply 202
                               │ before each send                │ 3. acknowledge separately
   data/bookings.json ◀── deliveredAt ◀── POST /acknowledgements ┘
```

**Key decisions**

- The server may send a confirmation more than once, but the device keeps one copy, so the guest sees it once.
- Only an acknowledgement with a secret token stops the sending. A message that was merely accepted doesn't count.
- A booking is saved before it is sent, and the device saves a confirmation before acknowledging it. If either process crashes, nothing is lost.
- Each decision about stored data is made and saved in one step, one at a time. Two requests can't get the same code.

**Extras beyond the brief**

- An alert after five attempts without an acknowledgement, while sending continues
- Deliveries that resume after a restart, and bookings that are safe to repeat
- A web page to run the scenarios, and `pnpm demo`, which kills both processes halfway
- Limits on request size and characters, automated tests and GitHub Actions

| Part                                       | What it is                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| [apps/booking-server](apps/booking-server) | The service: creates bookings and delivers their confirmations             |
| [apps/guest-device](apps/guest-device)     | The simulated guest's phone, which can be offline or lose acknowledgements |
| [apps/test-console](apps/test-console)     | An optional web page to run the scenarios and watch both sides             |
| [packages/shared](packages/shared)         | What they have in common: the messages they exchange and file storage      |
| [tests](tests), [scripts](scripts)         | The server and the device running together, and the demo                   |

The parts talk only over HTTP. The server and the device don't know that the page exists.

To follow the code, start with [delivery.ts](apps/booking-server/src/delivery.ts) (sending and retrying), then [booking-store.ts](apps/booking-server/src/booking-store.ts) and [json-file.ts](packages/shared/src/json-file.ts) (saving), then the device's [app.ts](apps/guest-device/src/app.ts). [tests/delivery.test.ts](tests/delivery.test.ts) runs both sides together through each failure.

## HOW TO RUN

You need Node 24 and pnpm 11. There is nothing to configure.

```sh
pnpm install
pnpm dev
```

Open http://localhost:5173. Each button on the page sets up a scenario and says what to look for: a normal booking, a guest who is offline, a lost acknowledgement, the same booking sent twice, and ten bookings at once. The page shows what the server knows next to what the guest sees.

To see that a restart loses nothing, run "Lost acknowledgement", stop `pnpm dev` with Ctrl+C and start it again. The page reconnects by itself, the booking becomes delivered, and the guest still has one message.

Without the page:

```sh
pnpm check    # formatting, types, all tests and the page's build
pnpm demo     # the hardest case with real processes, about 5 seconds
```

`pnpm demo` books while the guest is offline, loses the acknowledgement, kills both processes and starts them again. It then checks that the server knows about the delivery and that the guest has exactly one confirmation. GitHub Actions runs both commands on every push to `main` and every pull request.

### With curl

Start the server and the device in two terminals, so you can stop one without the other:

```sh
pnpm start    # booking server, http://localhost:3000
pnpm guest    # guest device, http://localhost:4000
```

Use a third terminal for the examples. To begin again, stop both and delete the `data` folder.

**1. A normal booking.** The response doesn't contain the code. The guest's terminal shows it, and so does the inbox.

```sh
curl -X POST localhost:3000/bookings -H 'Content-Type: application/json' \
  -d '{"reservationId": "R123", "guest": "ana@example.com"}'
curl localhost:4000/confirmations
curl localhost:3000/a2b34    # use the code from the inbox
```

**2. The guest is offline.** The server's terminal shows the failed attempts. The confirmation arrives at the next attempt after the device returns, at most 30 seconds later.

```sh
curl -X PUT localhost:4000/mode -d '{"mode": "offline"}'
curl -X POST localhost:3000/bookings -H 'Content-Type: application/json' \
  -d '{"reservationId": "R124", "guest": "luis@example.com"}'
curl -X PUT localhost:4000/mode -d '{"mode": "online"}'
```

Stopping `pnpm guest` with Ctrl+C and starting it again does the same with a real outage. If the guest stays away for more than about 30 seconds, the server's terminal shows an `ALERT` and `data/alerts.json` has the details. Sending continues, and the alert is marked as resolved once the guest acknowledges.

**3. The acknowledgement gets lost.** Use `{"mode": "lose-ack"}` in the same way. The guest has the confirmation, the server keeps sending, and the inbox counts the repeats it ignored. `pnpm demo` runs this case with a restart of both sides.

### Other ports

`pnpm dev` always uses ports 3000, 4000 and 5173. If one is taken, start the parts in three terminals and tell each where the others are:

```sh
PORT=3001 GUEST_URL=http://localhost:4001 pnpm start
PORT=4001 SERVER_URL=http://localhost:3001 pnpm guest
SERVER_URL=http://localhost:3001 GUEST_URL=http://localhost:4001 pnpm ui
```

`DATA_DIR` changes where the first two keep their files.

### Server API

| Request                                                 | Response                                                                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `POST /bookings` `{reservationId, guest}`               | `201 {reservationId, status}`. The same booking again: `200`. The same reservation for another guest: `409`                        |
| `GET /bookings`                                         | `200` with every booking, newest first: `{reservationId, status, createdAt, deliveredAt, progress, alert}`. No contact and no code |
| `GET /:code`                                            | `200 {confirmationCode, reservationId, guest, createdAt, deliveredAt}`, or `404`. `deliveredAt` is null until acknowledged         |
| `POST /acknowledgements` `{confirmationCode, ackToken}` | `204`, also when repeated. A wrong code or token: `404`                                                                            |

Invalid input gets `400` with the reason, and a body over 10 KB gets `413`. `progress` has the attempts so far, the last problem and the time of the next attempt.

## ASSUMPTIONS

**"Never receive the same confirmation twice" means that the guest never sees it twice.** The brief asks for this and for retrying until acknowledged. When an acknowledgement is lost, the server can't tell whether the confirmation arrived. Stopping could leave the guest with nothing, and sending again could deliver it twice. So the server may send more than once, and the device keeps one copy. The code is unique, so the device uses it to recognise a repeat, which it acknowledges again without showing.

**The guest's device can remember.** It saves a confirmation before acknowledging it. The other order could lose the confirmation for good, because the server stops sending once it gets the acknowledgement. A guest who changes phones between a lost acknowledgement and the next attempt would see the confirmation again.

**The channel is a webhook to a separate process, and the acknowledgement is a separate request.** This is how push services work: accepting a message doesn't prove that it reached the guest, so `202` doesn't count as delivery. Acknowledging in the webhook's own reply would be simpler, but an acknowledgement that came after the timeout would be ignored. WebSockets would need the open connection that the brief says not to assume.

**An acknowledgement needs a secret token.** Codes are short enough to guess. Without a token, a stranger could acknowledge a confirmation that never arrived and stop its delivery. The token goes only to the device, and tests check that responses and logs never contain it.

**After five attempts someone is alerted, but the server keeps trying.** It waits 1, 2, 4, 8 and 16 seconds, then 30 seconds between attempts. If the fifth attempt isn't acknowledged either, about 30 seconds after the booking, it raises one alert. Many systems would stop there and move the message to a dead-letter queue. The brief says to keep trying until the confirmation is acknowledged, and a phone that was off for an hour should still get its code, so the alert is an addition and not an end. Real waits would be minutes or hours; these are short so you can watch them.

**An alert is an entry in `data/alerts.json` and an `ALERT` line in the log.** They stand in for a real alerting service. The entry has what someone needs to investigate or to tell the guest by hand: the reservation, contact, code, number of attempts, last problem and time. A booking gets one alert at most, also after a restart, and `resolvedAt` is filled in when the guest acknowledges after all. Attempts themselves are only kept in memory, so a restart begins again with short waits and counts to five again.

**One reservation has one confirmation.** Repeating a booking returns its status without a new code or delivery, so a caller can safely retry after a network error. The same reservation with a different guest is refused.

**A code uses lowercase letters and digits without `0 o 1 l i`,** which are easy to confuse when read aloud. Lookups accept capitals. That leaves 28.6 million codes. By 10,000 bookings a collision is likely (about 83%), so each code is checked and saved in one step, and a taken one is replaced.

**Storage is a JSON file, and one server process uses it.** Keeping bookings only in memory would forget pending guests on a restart. The file is replaced in one step, so a crash leaves the old version or the new one, never half. Changes run one at a time, which keeps codes unique when requests arrive together. A damaged file, alerts included, stops the server when it starts, because carrying on would overwrite it.

**The file is what slows down first.** Each change waits its turn and rewrites the whole file. On an Apple M4 Pro, 1,000 bookings sent at the same moment were all accepted after 9 seconds and delivered after 14. Many acknowledgements took too long and were repeated, but every booking got its own code and nothing was lost or shown twice. That is enough for a small hotel, not for a large platform, which needs a database.

**The contact is plain text.** It could be an email, a phone number or a device id; only the channel needs to understand it.

## NOT BUILT

- **Protection for `GET /:code`.** This is the weakest point. Anyone can try codes, and a hit reveals a guest's contact. With 10,000 bookings, about 1 guess in 2,900 would hit. The brief asks for this endpoint, so it works as described. Before real use I'd add rate limiting and ask for a second detail, such as the guest's surname.
- **A login for `GET /bookings`.** The page needs this list. It leaves out contacts and codes, but anyone can still see every reservation id. It also has no paging.
- **Several server processes.** Each would overwrite the other's file. That needs a shared database with a unique index on the code.
- **Acting on an alert.** Nobody is notified for real. The page shows alerts, but nothing lets you correct a mistyped contact or cancel a delivery. A mistyped contact is therefore retried forever, but someone knows about it.
- **Spreading out retries.** After a restart, every pending confirmation is sent at once. With many of them I'd add random delays and a limit on simultaneous sends.
- **Safety against a power cut.** The file's contents are flushed to disk, but the folder entry isn't, so a power cut right after a save could bring back the previous version. A crash of the process can't.
- **Encryption of stored contacts.** It wouldn't help to show reliable delivery.
- **Tests for the page.** Its types and build are checked, and I tried every scenario in a browser.

## AI LOG

I used Claude Code with Claude Opus 5.6 for the plan, the code, the tests and this README. It worked in steps and stopped after each one, so that I could review the changes and commit them.

**What I decided**

- I asked for a plan before any code, and set the priorities: correct and simple over sophisticated.
- I chose a separate acknowledgement request. The AI had recommended acknowledging in the webhook's reply.
- I chose to make repeated bookings safe instead of rejecting them.
- I sent the first plan back with changes: prevent two delivery loops for one booking, keep the first delivery time when an acknowledgement is repeated, make sure no background error can abandon a booking, keep the token out of logs and responses, move the guest's contact from the URL to the body, and test a lost acknowledgement followed by a restart of both sides.
- After reading the finished README, I asked for a limit of five attempts and an alert. The AI pointed out that stopping would break the brief's rule to keep trying, so I chose to alert after five attempts and continue.
- With the core finished, I asked for a simple page to try the scenarios, kept completely separate, and for a structure that makes each part easy to identify. I suggested a pnpm workspace with React, Tailwind and shadcn. The AI proposed the division into `apps/` and `packages/`, and I approved the plan first.

**What was wrong and got corrected**

- The first plan claimed that one loop per booking needed no tracking. A booking created while the server starts could have got two loops. `start` now checks for a running one.
- Node's JSON errors can quote the text around a mistake, which could have put a token in the logs. Those errors are now replaced with a fixed message.
- When everything was finished, I asked for a review by a second AI agent that got the brief and the code, but not the first one's conclusions. It found no unmet requirement, but four smaller problems: an alert that didn't say why the connection failed, no limit on request size, line breaks that could fake a line in the log, and wrong instructions for changing the ports. The first agent reproduced and fixed them.

**How the AI's work was checked**

- Besides running the tests, the AI broke the main guarantees on purpose, one at a time, such as removing the save queue or acknowledging before saving. Tests failed each time.
- It ran the real processes through an outage, a lost acknowledgement and `kill -9` on both sides, and ran every scenario on the page in Chrome.

## TIME SPENT

About 2 hours 25 minutes in total on 31 December 2026, from about 08:40 to 10:33 and from 14:38 to 15:10, including planning and review. The start is my estimate. The rest comes from the clock and the commit times.

| Step                                                | Time   |
| --------------------------------------------------- | ------ |
| Reading the brief and planning                      | 50 min |
| The service, the simulated device, tests and README | 20 min |
| Alerts, demo and CI                                 | 25 min |
| Test page and new structure, including planning     | 20 min |
| Second review, fixes and final README               | 30 min |
