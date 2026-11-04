# Deployed stability source (2026-11-04)

Version 1.3.1-ydnakif.2 matches the existing Pi installation; no live Tuya upgrade was performed.

LoginHelper shares in-flight login, cancels obsolete refresh/retry timers, and handles retry scheduling. APIInvocationHelper handles transient API errors and authentication refresh. The four TypeScript files were recovered from the installed package and rebuilt successfully. The four generated JavaScript files exactly match the deployed SHA-256 hashes.

The recovery manifest applies these two verified runtime files over the previous 1.3.1-ydnakif.1 release archive. No account credentials are stored here.
