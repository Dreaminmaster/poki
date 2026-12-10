# Read-only shadow feasibility: review packet

## Evidence already verified
- Pinned upstream base: edc5c3e955a351d16f31c1c377eecc1b002ff95c.
- Independent archived Node reproductions: seven outputs, including deliberately incorrect semantic hints.
- Swift dependency and existing fake runner: 30/30 tests at 0d9643c0910df5c146ca989622ca43fba9d3a7c9, https://github.com/Dreaminmaster/poki/actions/runs/48587812040/job/149299079707. Native six-case comparison: three correct hints, one wrong hint, one missed valid hint, one correct abstention. Seven Node outputs reproduced; no input dispatched.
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

## Related upstream work and non-duplication

- [#447](https://github.com/JosssphZhou/poki/issues/447) requested installed app coverage, aliases, recording-based learning and a task-end behavior preference. Maintainer closed it as completed, referencing #331 and #449.
- [#331](https://github.com/JosssphZhou/poki/pull/331) implements installed-app discovery, app names/icons and chat debug evidence. [#449](https://github.com/JosssphZhou/poki/pull/449) handles NetEase Cloud Music aliases. Neither should be repeated in the proposed study.
- The research request is specifically a read-only feasibility evaluation of semantic hints from existing observations. It does not propose a replacement for installed-app discovery, video-based learning, or a change to task-end behavior. Search of cross-app, skill/learning, shadow, adaptive, skill/transfer, 自学习 and 自主学习 did not find an exact duplicate; #447 is related. Respect the maintainer's decision, and ask whether the narrower study is useful rather than asserting a missing feature.
