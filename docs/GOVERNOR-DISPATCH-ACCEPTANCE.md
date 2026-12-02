# Governor map instructions and acknowledgement

The governor selects a point on the CNX map and gives an instruction to the duty officer. CNX must show the difference between a draft, a recorded request, a message accepted by Telegram, and a duty officer accepting the assignment. Field reports need a separate origin and review path so a public report cannot appear as a governor instruction.

The office display proceeds independently in PR #19. Preserve the pin UI, protected route and mock transport tests in PR #7 as the starting implementation.

## Integration contract

- Recognize authorized senders and use a new private credential. Verify the recipient is Thailand Smart City CDP. Keep the bot credential and recipient mapping on CDP.
- Record a stable request ID when CNX submits the instruction. The bridge owns deduplication and must return the same receipt if a connection drops after it records the request. A changed instruction gets a new ID.
- The submit receipt identifies the recorded request and reports whether it is queued or accepted by Telegram. Show an explicit uncertain state after a timeout. Provide authorized status lookup before retrying.
- A duty officer acknowledges the same ID through the agreed channel. Show acknowledgement time and the responsible role. Do not publish contact data, credentials, exact operational coordinates or instruction text in public feeds or logs.
- The existing CNX draft validates queued and sent receipts. It needs a verified bridge status and acknowledgement contract before wiring the UI to production. The 1 December read check of the configured CDP path returned 404. A read check cannot establish whether a POST route exists.

## Acceptance

1. Use a local fake bridge to rehearse a pin, review its coordinates, submit, lose the connection after recording, retry the same request ID, and observe a single delivery. Check unauthorized and failed requests as well as an unchanged map position when leaving the form.
2. Obtain the receiving owner's bridge contract and verify authorized sender, recipient, status lookup and acknowledgement handling. Agree a clearly labeled test instruction with the recipient before using live Telegram.
3. Record the matching request ID, receipt and duty-officer acknowledgement. Activate production only when the witnessed check passes.
