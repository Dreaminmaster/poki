# Adaptive App Learning — research proposal

Status: independent fork-only research; no production integration or upstream approval.
Base: upstream edc5c3e955a351d16f31c1c377eecc1b002ff95c. AI assistance: ChatGPT.

## Gap and hypothesis

Poki already records semantic skill targets, parameterizes inputs, checks end labels, counts stops, marks stale skills, and can save successful Decider repairs. See docs/ios-core.md (Skills and notes), native/ios/PokiCore/Sources/PokiCore/Routines.swift. Do not replace those mechanisms. The additional hypothesis is that a verified task trace can supply a reusable *intent contract* across apps, while a fresh observation rebinds its targets. A saved app-specific transition is evidence, not authority to act in another app.

## Phase 0: standalone synthetic contract experiment

Run `node research/adaptive-app-learning/experiment.mjs`. This is a deterministic executable thought experiment, not a benchmark of existing Poki or an app-specific automation adapter. Exact-locator replay is an intentionally limited control, not Poki's real skill runner. The semantic policy uses a hand-authored bilingual vocabulary, role matching, and a fixture-provided effect label. It learns the contract sequence from a successful trace; it does not learn the vocabulary or infer safety. The fixture oracle checks the requested synthetic result independently of selection. Reject ambiguous/missing targets, unknown or write effects, stale views, uncertain receipts, incorrect final result, and over-budget runs; only verified traces can be promoted. No real phone input, screenshots, model calls, accounts, or external data.

Recorded run: 1 exact-control and 4 semantic-policy verified goals in 11 constructed cases (four intended-success, seven negative cases). All assertions passed in the JS execution environment. These numbers are not generalization, speed, or real-world success-rate claims. Both policies share the same safety guards. The experiment is designed to expose limitations, not prove superiority to Poki.

## Proposed architecture, pending maintainer agreement

1. Start with an opt-in, task-scoped learning mode. No background crawling. Existing look/do observations and approval/handoff checks remain the authority. Prefer current skills and per-app facts before proposing exploration.
2. Extract a candidate goal contract from a verified trace: abstract intent, source app and observed version (if available), screen predicates, semantic target description, expected state, allowed parameters, verification source, negative conditions, evidence provenance and expiry. Separate app-specific locator and cross-app intent. Never persist secrets, user content, raw screenshots or arbitrary UI instructions in transferable knowledge. Do not automatically export or share.
3. Rebind on each fresh observation. Treat a screen fingerprint as a retrieval hint, never identity or authorization. Distinguish app, screen, modal, selection state and locale; refuse ambiguous matches. Do not use old element numbers or stale screenshot coordinates. Missing information returns to the existing agent/owner.
4. Use a bounded graph of *observed* state transitions only when it helps the current task. Distinguish dispatched, observed and verified transitions. Unknown outcomes require observation before any retry. A graph edge never grants permission, and cannot override approval requirements. No exploratory purchases, sends, deletes, writes, permission grants, authentication or account changes. Unknown effects fail closed. Read-only intent alone is insufficient to establish safe actual effects.
5. Promote only independently verified successful experience. Store failed attempts as scoped negative evidence rather than executable instructions. Separate hypothesis, observed, validated and stale status. Owner locks, undo, retention and privacy rules remain authoritative. Require explicit review before allowing learned behavior to be reused across apps.
6. Evaluate on held-out app families and version/locale variants. Compare existing Poki as-is, current skill replay, semantic retrieval without exploration, and bounded learning. Use identical model, task goal, permissions, observation/action and time budget. Measure independently verified completion, false completion, unsafe dispatched input, uncertain repeat, action/model count, elapsed time and token cost. Report individual cases and uncertainty; no success claims from synthetic fixtures alone.

## Research references

- AppAgent, autonomous exploration and demonstrations: https://arxiv.org/abs/2312.13771
- Mobile-Agent-E, tips and shortcuts: https://arxiv.org/abs/2501.11733
- AndroidWorld, parameterized tasks and state-based success: https://google-research.github.io/android_world/
- DroidBot, UI transition graph: https://github.com/honeynet/droidbot

These are design precedents, mostly Android; no code copied and no iOS applicability claimed without evaluation.

## Gates and non-goals

Before any product implementation, obtain maintainer acceptance through an issue, as required by CONTRIBUTING.md. Do not replace existing Skill/Decider, alter approval enforcement, add autonomous background actions, modify phone-operation primitives or open a large PR without agreement. An initial accepted implementation should be a narrowly scoped candidate generator/verification gate, not a new general-purpose agent. Native tests should use a controlled synthetic app first; then consented real app tasks, paired baseline, no externally visible side effects. Stop if the experiment cannot reliably distinguish goal completion from screen changes.

## Phase 0b: evidence accumulation and abstention

Run `node research/adaptive-app-learning/evidence-experiment.mjs`. Unlike phase 0, the transferable alias table starts empty and is populated from synthetic verified demonstrations. Intent labels, family IDs, effects and goal checks are supplied by fixtures, not inferred from a real UI. Two independently attributed app families are required for an alias to be proposed in a matching semantic state; repeated demonstrations from one family, contradictory mappings, known negative evidence, unsuccessful or unconfirmed traces do not qualify. Ambiguity, changed effects, stale observations and unseen aliases cause abstention. A proposed candidate is not authorization or completion. All 13 synthetic checks passed. The threshold of two families is a research heuristic, not a calibrated guarantee. Real exploration and safety inference remain unimplemented.

## Phase 0c: bounded exploration of unseen synthetic graphs

Run `node research/adaptive-app-learning/graph-experiment.mjs`. The planner gets observations and receipts, not hidden transitions or the independent goal oracle. It records observed transitions, tracks attempted controls, uses visible Back controls to return, and stops on cycles, ambiguity, stale observations, unapproved effects, unknown receipts, unexpected app changes and exhausted budgets. Only the external evaluator can promote a graph after confirmed goal completion. The simplified greedy control receives the same observations and budget but cannot backtrack. All 13 scenario checks passed. The detour fixture demonstrates navigation recovery; the deceptive result fixture distinguishes a visible match from actual success. Exact fixture state IDs and read-effect labels are supplied by the synthetic adapter; neither real screen identity nor real-world effect classification is solved here. The exported graph contains synthetic labels, not a production privacy-safe representation. No real Poki performance claim.

## Phase 0d: structural retrieval hints from Element-shaped observations

Run `node research/adaptive-app-learning/observation-experiment.mjs`. The input mirrors fields in upstream `Screen.swift`'s flattened Element (type, label, value, identifier, frame, node/end, enabled, selected, fromPicture). Full/fresh/source and app/version/locale are proposed adapter envelope fields, not a claim that current look returns them all. No real capture or production adapter is implemented. The index uses a fixed limited label vocabulary, roles, coarse normalized screen regions, duplicate counts, selected/disabled states and visible Alert/Sheet evidence. It deliberately ignores changing list text, raw values, identifiers, numbers and geometry. It refuses incomplete, stale, OCR or secure-field observations. App/version/locale boundaries are conservative; unknown version/locale must not authorize reuse. Known contradictory screen classes quarantine the same descriptor. An unseen collision cannot be detected by this lossy representation, and a visible modal may not be exposed in the tree. A retrieval hint never establishes state identity, permission, or success; re-read targets and independently verify the goal. All 21 synthetic checks passed; four privacy sentinels were excluded from the descriptor. This is not a privacy guarantee or a real-device benchmark. Existing Screen.swift enabled defaults are not permission evidence.

## Phase 0e: offline observation-to-learning integration

Run `node research/adaptive-app-learning/closed-loop.mjs`. Three WDA JSON fixture subsets transcribed from pinned upstream tests (Settings, Calculator, WeChat) are parsed using a bounded research adapter. The candidate-generation experiment connects structural observations, verified-trace evidence and fresh semantic lookup. It distinguishes `sent` from observed effect and independently verified goal, rejects missing enabled evidence, and never exposes a dispatch interface. All 24 assertions passed. The input trees are upstream **synthetic** test fixtures, not real captures. Fixture metadata still supplies task context, goal verification and effect classification. No autonomous exploration executor or actual Poki adapter is implemented by this phase. The previously separate graph planner is not connected to native input. The next step is an approved read-only shadow integration and independently recorded, consented observations; do not present this as production learning.
