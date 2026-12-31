# Working on reliable delivery

A small service that gives each booking a confirmation code and delivers it to the guest over an unreliable channel until the guest's device acknowledges it. Node 24, Hono and Zod, with JSON files for storage.

Start with README.md for what it does and why. Check the working tree before editing.

## Keep it simple

- Build what the README describes. Don't add a layer, option or dependency for a need that doesn't exist yet.
- Treat the repository as public. Use invented guests such as `ana@example.com`, and check the staged diff for credentials and personal data.

## Write files in reading order

After imports and essential types, put the main exported function first. Follow it with private helpers in the order the reader meets them. Keep a dependency above its first use when module initialization requires it, such as a schema built from another schema. Comments explain why, not what.

## Project layout

- `apps/` holds what runs: `booking-server` is the service and `guest-device` simulates the guest's phone. They talk only over HTTP and never import each other.
- `apps/test-console` is a web page for trying the scenarios. It uses the HTTP APIs and imports only types from `packages/shared`. Nothing else may depend on it. Its `src/components/ui/` comes from shadcn; add a component with `pnpm dlx shadcn add <name>` inside `apps/test-console`, and don't edit it by hand.
- `packages/shared` holds what the apps have in common: the messages they exchange (`api.ts`) and file storage (`json-file.ts`). The stored booking stays private to the server.
- A unit test sits beside its file as `<name>.test.ts`. Tests that run the server and the guest together are in `tests/`.
- Infer types from Zod with `z.infer`. Never restate a shape by hand.
- Name files in lower case with hyphens, React components included: `app.tsx`, `scenario-picker.tsx`.
- Split a file by responsibility, never to reach a number of lines.
- Node runs the TypeScript directly: import with the `.ts` extension, and don't use enums or parameter properties.

## Rules that are easy to break

- **Storage is asynchronous.** Always await it, and assume that anything may have changed after an `await`.
- **Check and save in one step.** A decision that depends on stored data belongs inside a single `update` call. Reading first and saving later lets two requests make the same decision.
- **Save before acting.** Save a booking before sending it, and save a confirmation in the inbox before acknowledging it.
- **`ackToken` is a secret.** It goes to the guest's device and nowhere else. Never put it in another response, a log line or an error. Build responses field by field, and never log a request body or a JSON parsing error, which can quote the text around it.
- **A delivery loop ends only when the booking is delivered or the server stops.** Log any other error and try again.

## Finish a change

- Run `pnpm fix`, then `pnpm check`. Run `pnpm demo` too after a change to delivery, the guest device or either `server.ts`. After a change to the page, try it with `pnpm dev`, because it has no tests. Cover the failure path as well as success.
- Keep the README true, and its commands executable.
- Report what changed, what ran and any remaining gaps.
- The user reviews and commits. Don't commit or push unless asked. End the report with a commit message to paste, in the form `type(scope): subject`: imperative, lower case, no full stop. Add a list of what was done, and why where it isn't obvious. Describe only what the diff contains.
