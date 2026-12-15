# Agents Write Faster. Review Decides What Ships.

![Agents Write Faster. Review Decides What Ships.](./cover.svg)

A team adopts coding agents and the dashboard improves within a month. More commits. More pull requests. More lines changed. Then someone asks why the release still takes the same number of weeks, and the room goes quiet.

Three pieces of work published in the last few weeks point at the same answer. Code is arriving faster than anyone can check it. Review, not writing, now sets the pace.

## What 655 firms showed

Fiona Chen and James Stratton at Harvard studied 445 million work events from 720,542 workers at 655 firms, covering January 2021 to August 2026. Their working paper, in its November 19, 2026 version, compares firms that adopted AI coding tools early with firms that adopted later. It is a working paper, not a peer reviewed journal article, so treat the numbers as careful estimates rather than settled fact.

Twelve months after firms adopted coding agents, on top of the assistants many already had, the changes looked like this:

| Measure, 12 months after agent adoption | Change |
|---|---|
| Lines of code | +44.0% |
| Commits | +36.0% |
| Pull requests opened | +35.7% |
| Jira issues resolved | +13.7%, borderline significant |
| Time from review request to merge | +56.1% |
| Review comments per pull request | +38.6% |

Read that table from top to bottom and the story is plain. Output that is easy to count rose by a third or more. Finished work rose by much less, and even that estimate sits near the edge of what the data can support. The gap between the two is sitting in review.

The authors put numbers on the wait. The average pull request took 1.99 more days to go from review request to merge, a 56.1% rise on a baseline of 3.56 days. Code waited longer before anyone started reviewing it, and the review itself took longer once it started. Pull requests did not get bigger. Reviewers left more comments on changes of about the same size, which the authors read as a sign that code entering review needed more correcting.

![Where the extra code goes: pull requests up 35.7%, resolved issues up 13.7%, time to merge up 56.1%](./review-bottleneck.svg)

## Review cannot be handed to whoever is free

The obvious fix is to spread review work around. The data says that is harder than it sounds. In the Harvard data, 82.8% of reviews are on code the reviewer has worked on before. If reviewers were picked at random, that figure would be 17.2%. Review is not a generic task. It depends on knowing the module, its history, and the ways it has broken before.

That is why the bottleneck bites hardest in large codebases. In the third of firms with the most repositories, time to merge rose 69.7% after agent adoption. In the third with the fewest, it rose 25.4%. The more code there is to know, the fewer people can vouch for a change to any given part of it.

One engineer quoted in the paper described a project where only one senior engineer was allowed to approve changes, and he could review code once a week. Most teams have a softer version of that person. Agents do not remove that constraint. They feed it more work.

The arithmetic is simple. Engineers spend 30 to 40% of their time writing code, per the paper. Speeding up that step alone moves the total only so much, and it lengthens the queue at the next step.

## Green tests are not the same as a good change

A second study explains why reviewers are leaving more comments. GoodCodeBench, submitted to arXiv on December 4, 2026 by Peiyang Liu and co-authors, tests agents on 100 real code review tasks from 91 GitHub repositories. The tests already pass in every task. The job is the structural work a human reviewer asked for: split a tangled module, clean up an API, remove duplicated branches, simplify control flow.

Across 13 models and 1,300 runs, 90.2% of patches compiled and kept the existing tests green. Yet 51.4% of those test-passing patches failed the maintainability review. Only 43.8% of runs earned unanimous approval from the three judge models. The best result was 72%. Some models kept tests green on more than 95% of tasks and scored as low as 26% on maintainability.

The failure modes are familiar: a thin wrapper around the same tangled code, a migration finished at the main call site and left half done elsewhere, error handling quietly changed on a path no test covers. None break CI. All land on a reviewer, or slip past and become the next person's problem. A patch that passes tests and fails review is not output. It is work moved from author to reviewer.

## A second agent is not a second opinion

If review is the bottleneck, why not let agents review too? Google Cloud engineers tested that idea at scale and published the results on December 12, 2026: more than 1,300 graded runs and 90 security simulations.

The results were not comforting. Of 37 runs that passed the agent's own test suite, 27 failed a secret answer key the agent never saw. About 86% of 170 graded runs had surviving mutants, meaning small deliberate changes to the code that the tests did not catch. Twenty identical workers running in parallel passed 81.2% of standard checks and caught zero of 12 planted faults.

Adding a reviewer agent helped less than expected. In a 720-run trial, an enforced AI design check repaired all 149 requirements it flagged. But the requirements it did not flag failed more often with the check in place, 6.8% against 5.1% without it. In the security simulation, a second officer agent questioned fewer than 5% of the first officer's approvals and blocked none of the attacks the first one missed. When both seats used the same model family, the second passed through 87% to 100% of the first seat's misses.

What worked was mechanical. Mutation testing wired into the pipeline, with surviving mutants sent back to the agent as a repair list for up to two cycles, cut weak-test gaps by 14% with no loss in code quality. A gate that blocks a change if an existing passing test regresses. A check that rejects fake test doubles in production code. In the authors' words, telling agents to be cautious gets you a nice report, and putting the gate in the line gets you a repair.

The Harvard data agrees. By July 2026, 79.1% of firms had used an AI review tool, but AI wrote 23.3% of review comments and only 10.8% of pull requests got even one AI comment. AI review sits in front of human review. It has not replaced it.

## What to change on a real team

**Measure the queue, not just the output.** Track time from review request to merge, time waiting before review starts, and reviews per reviewer per week. If pull requests are up 35% and resolved work is up 10%, the difference is waiting somewhere, and now you know where to look.

**Make the change cheap to check.** Small pull requests, tests that pin down behavior rather than just execute code, and a short note on what changed and why. Every minute an author saves by skipping this is a minute a reviewer spends reconstructing it, usually at a higher hourly rate.

**Put the mechanical checks in CI, owned by the target branch.** Mutation testing on changed code, a ratchet that fails when a passing test is deleted or starts failing, complexity and duplication budgets on the diff, and a search for leftover callers when a public symbol changes. These run before a human looks, so human time goes to design and risk, not to catching partial migrations.

**Use a different model family for review, and tell it to disagree.** Google's best hands-off pairing put a decisive model first and a cautious model from another family second. Same-family review mostly ratifies the first opinion.

**Protect reviewer time like you protect on-call time.** If one or two seniors carry most approvals, that is the team's real speed limit. Budget review in sprint plans, rotate it where knowledge allows, and spread module knowledge on purpose so more people can approve safely.

**Count finished work.** Lines, commits, and pull requests flatter agents. Resolved issues, time to merge, and defects found after release tell the smaller, truer story.

## The honest limits

None of this says agents are not useful. Finished work did rise in the Harvard study, and the best models in GoodCodeBench cleared review about seven times in ten. Google's final setup, with three to four specialized roles, mixed model families, and hard gates, caught 12 of 12 planted faults in its own tests.

Each study has limits. The Harvard paper covers firms on one analytics platform, mostly medium to large. GoodCodeBench grades with LLM judges, a proxy for human review. Google's workloads were self-contained Python repositories, and its mutation gain still needs wider replication.

The shared direction is still hard to ignore. Writing code got cheaper. Checking it did not. Teams that keep buying writing speed while review stays fixed will get a longer queue and call it productivity. Teams that invest in the checking step, with gates machines can run and time humans can actually spend, are the ones who will ship more.

## Sources and dates

- Fiona Chen and James Stratton, Artificial Intelligence in the Firm: Bottlenecks in Software Production, Harvard working paper, current version November 19, 2026: https://fion.ac/jellyfish.pdf
- Peiyang Liu et al., GoodCodeBench: Evaluating Repository-Level Maintainability Agents from Real Code Reviews, arXiv, submitted December 4, 2026, revised December 9, 2026: https://arxiv.org/abs/2612.07307
- Jason Davenport and Wei Hsia, Designing Better Loops: How to Build Reliable Guardrails for Multi-Agent Coding, Google Cloud Blog, December 12, 2026: https://cloud.google.com/blog/topics/developers-practitioners/designing-better-loops-how-to-build-reliable-guardrails-for-multi-agent-coding
