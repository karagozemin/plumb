# Architecture decisions

- One TypeScript repository and one loopback Node HTTP server. Vite serves the same browser entry point in development and builds the production WebView.
- Bybit Demo uses an independent SQLite store and a local unlock code. Judge Mode has its own session namespace, adapter and store. The Even Hub package runs an isolated offline paper scenario.
- Paper defaults to an illustrative fixed price of 100,000 USDT so the demonstration isolates a change in quantity. The local app can opt into public price reads.
- Demo credentials were absent at the initial feasibility check. Authenticated writes default to disabled. Order testing requires explicit authorization.
- The offline package uses WebView storage when available and retains a memory-backed scenario for hosts with storage disabled. The local server uses SQLite for active paper and Demo sessions.
- The first conclusive simulator run uses controlled paper balances. The official CLI produces the package and the static offline build is simulator-tested. Even Hub installation remains open.
- The release publishes implementation, run artifacts and submission documentation. The original Word and Markdown PRDs remain local.
