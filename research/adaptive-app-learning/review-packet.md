# Read-only shadow feasibility: review packet

## Evidence already verified
- Pinned upstream base: edc5c3e955a351d16f31c1c377eecc1b002ff95c.
- Independent archived Node reproductions: seven outputs, including deliberately incorrect semantic hints.
- Swift dependency and existing fake runner: 27/27 tests at b6d3e9b85b52683f6f08b1dbca339c3ae1a3bc6f, https://github.com/Dreaminmaster/poki/actions/runs/48571453338/job/149240299551.
- No real iPhone, real third-party app, model comparison, independently observed real effect, or production integration.

## Minimal review request
Ask whether a task-local, explicitly opted-in, read-only feasibility study is welcome. First collect only redacted aggregate structural observations from an existing successful full read, using a controlled synthetic test app or existing PokiGym task. No extra look/do, no persistent memory, no external export, no changed decisions or input primitives, no added permission. Review the observation and consent boundaries before writing any production integration. The fork research is not proposed as a large PR.

## Proposed controlled experiment (not run)
1. Freeze upstream revision, fixture app, model configuration (if used), task and rubric before testing.
2. Start with consented synthetic tasks with independent expected outcomes, no accounts or external side effects. Use identical task budgets and observations. Record existing Poki result; score shadow hints separately and do not dispatch them.
3. Keep app families and task variants separate between training and evaluation. Explicitly count incorrect hints, missed valid hints, abstentions, rejected observations, extra tool requests, and elapsed processing cost. Report individual cases, not only averages.
4. Include identical-looking controls with different effects and a known contradictory example. A hint is not authorization. No real-world effect verification claim can be made from accessibility alone.
5. Stop on owner handoff, task end, changed app or sensitive observation; clear task-local data. No auto-export or persistence. A loss of current observation cannot be repaired by using an old summary.
6. Compare actual baseline only after maintainer approval and an available controlled simulator/device. Do not generalize synthetic scores to existing Poki.

## Decision gate
No product code or upstream PR before maintainer agreement. A positive feasibility result supports only a discussion about the next experiment. There is no justification yet for autonomous execution or approval changes.
