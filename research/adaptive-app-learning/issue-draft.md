# Proposal: opt-in read-only study of cross-app skill learning

### Goal or use case

Explore whether verified experience can help Poki understand unfamiliar apps without repeated per-app adaptation.

### Current limitation

Poki already has semantic skills, app memory, end checks and Decider repairs. Cross-app intent transfer is a hypothesis, not an established gap in measured performance. In our offline synthetic comparison, visually identical controls produced incorrect hints; independent real-world effect evidence remains unresolved.

### Affected area in Poki

Poki iPhone app

### Impact

Potentially fewer repeated adaptations for unfamiliar apps; no measured real-device benefit yet.

### Proposed solution

Would a narrowly scoped, opt-in read-only shadow feasibility study be welcome? Reuse existing full observations, without additional phone-tool calls, changing decisions, retaining private data, or granting permissions. Start with a controlled synthetic app, frozen task rubric and held-out cases; score hints separately against independently verified outcomes and the existing Poki baseline. Fork-only research has seven reproducible offline experiments and 27/27 Linux Swift tests against the existing PokiCore dependency and synthetic runner ([test log](https://github.com/Dreaminmaster/poki/actions/runs/48571453338/job/149240299551)). Two misleading synthetic controls are documented; no real-device or safety guarantee is claimed. [Research](https://github.com/Dreaminmaster/poki/tree/research/adaptive-app-learning/research/adaptive-app-learning). No production implementation before maintainer agreement. AI assistance: ChatGPT.
