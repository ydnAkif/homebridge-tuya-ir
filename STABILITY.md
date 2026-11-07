# Deployed stability source (2026-11-04)

Version 1.3.1-ydnakif.2 matches the existing Pi installation; no live Tuya upgrade was performed.

LoginHelper shares in-flight login, cancels obsolete refresh/retry timers, and handles retry scheduling. APIInvocationHelper handles transient API errors and authentication refresh. The four TypeScript files were recovered from the installed package and rebuilt successfully. The four generated JavaScript files exactly match the deployed SHA-256 hashes.

The recovery manifest applies these two verified runtime files over the previous 1.3.1-ydnakif.1 release archive. No account credentials are stored here.

## 2026-11-07 audit fixes

Incomplete discovery rejects the entire remote list and preserves cached accessories. Empty successful lists complete normally. Invalid IDs never reach UUID generation. Discovery retries with bounded backoff. Requests have a hard 10-second deadline and a single completion callback. Generic and AC setters await cloud acknowledgment and propagate failures. IR power remains a toggle without physical feedback; API success cannot establish the actual appliance power state after a manual remote command or restart.
