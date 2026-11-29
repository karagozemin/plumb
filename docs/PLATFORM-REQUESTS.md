# Platform feature requests

## Even Hub

**Expose a development and test entrypoint for lifecycle and device status.** The simulator exercised the real SDK display and gesture flow. The simulator does not emit actual connection-status events. Let a replay-controlled session emit foreground exit, foreground entry, disconnect and reconnect with the same event envelope as the device. This would make stale approval and recovery paths reproducible before hardware QA. [Simulator fidelity notes](https://hub.evenrealities.com/docs/test/simulator)

**Support explicit typography and measurement for numeric readouts.** Text containers use a baked-in font with no sizing API. A measured numeric style or a text-measurement call would let monitoring apps show a dominant signed amount and verify that it fits on the lens without sending images. [Display API](https://hub.evenrealities.com/docs/build/display)

## Bybit Demo Trading

**Publish a linked sample for reduce-only acknowledgement, executions and position verification.** Document a Unified demo fixture with one client order link ID across create, realtime/history, execution list, and a refreshed BTCUSDT position. Include a partial fill and the eventual consistency window. Provide an explicit retention/status response for aged-out Demo order links so clients can distinguish temporarily unavailable records from expired history. [Demo Trading API](https://bybit-exchange.github.io/docs/v5/demo)
