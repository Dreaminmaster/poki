# Proposal: opt-in read-only study of cross-app skill learning

### Goal or use case

Explore whether verified experience can help Poki understand unfamiliar apps without repeated per-app adaptation.

### Current limitation

Poki already has semantic skills, app memory, end checks and Decider repairs. Related [#447](https://github.com/JosssphZhou/poki/issues/447) was closed with app discovery and alias improvements (#331, #449); this proposal does not revisit those features or request recording-based learning. Cross-app intent transfer is a hypothesis, not an established gap in measured performance. In our offline synthetic comparison, visually identical controls produced incorrect hints; independent real-world effect evidence remains unresolved.

### Affected area in Poki

Poki iPhone app

### Impact

Potentially fewer repeated adaptations for unfamiliar apps; no measured real-device benefit yet.

### Proposed solution

Would a narrowly scoped, opt-in read-only shadow feasibility study be welcome? Reuse existing full observations, without additional phone-tool calls, changing decisions, retaining private data, or granting permissions. Start with a controlled synthetic app, frozen task rubric and held-out cases; score hints separately against independently verified outcomes and the existing Poki baseline. Fork-only research has seven reproducible offline experiments and 30/30 Linux Swift tests against the existing PokiCore dependency and synthetic runner ([test log](https://github.com/Dreaminmaster/poki/actions/runs/48587812040/job/149299079707)). The native six-case evaluation returned three correct hints, one wrong hint, one missed valid hint and one correct abstention; no input was dispatched. Two misleading synthetic controls in the earlier Node comparison are documented; no real-device or safety guarantee is claimed. [Research](https://github.com/Dreaminmaster/poki/tree/research/adaptive-app-learning/research/adaptive-app-learning). No production implementation before maintainer agreement. AI assistance: ChatGPT.
