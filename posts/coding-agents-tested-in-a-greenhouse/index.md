# Your Coding Agent Was Tested in a Greenhouse

![Your Coding Agent Was Tested in a Greenhouse](./cover.svg)

The script works on your laptop. It works in CI. Then the nightly job runs it as a service account, with a stripped PATH, a different locale, and a file descriptor limit nobody mentioned, and it fails at 2 a.m. on data it handled fine in testing.

Every engineer has a version of that story. A benchmark published on December 17, 2026 now puts a number on how badly coding agents handle it. The short answer: when one property of the host changes, agents that looked near perfect start failing about half the time.

## One setting changed, half the passes gone

TwinEnv-Bench, by Hengjie Zhu and co-authors, takes 93 scripting, systems, and data engineering tasks and runs each one twice. The prompt, the starting files, and the grader stay identical. Only the machine changes. One run gets a standard container with the usual defaults. The other gets the same container with a single verified operating system property shifted: an encoding, a permission model, a mount boundary, a resource limit, a scheduler environment, and so on across 31 mechanisms in five layers.

Nine frontier models ran 5,022 paired trajectories. In the standard container they averaged 99.0% pass rate. The task logic was not the problem. In the shifted container the mean pass rate fell to 48.3%. Strict reliability, meaning the same task passed all three runs, fell to 33.6%.

The pairing is what makes this hard to wave away. Across all 837 task and model pairs, 429 passed in the baseline and failed in the shifted host. Zero went the other way. And 98.8% of the target failures were on tasks the same model had just solved in the baseline. The code did not get harder. The room changed.

| Condition | Result |
|---|---|
| Baseline container, pass rate | 99.0% |
| One host property shifted, pass rate | 48.3% |
| Shifted host, pass all three runs | 33.6% |
| Pairs that passed baseline and failed shifted | 429 of 837 |
| Pairs that failed baseline and passed shifted | 0 |

![Pass rate falls from 99.0% in a standard container to 48.3% after one host shift, and strict three-run reliability is 33.6%](./greenhouse-collapse.svg)

## The failures you cannot see in testing

The authors split the shifts into two kinds, and the split matters more than the headline number.

In 37 tasks the shift announces itself. A package index is unreachable, a command flag errors, output comes back visibly wrong. An agent can react the way it reacts to a stack trace: read the error, patch, retry. Agents are decent at this loop because most of their training and evaluation rewards it.

In 56 tasks the shift stays silent. Sample inputs run clean. The constraint only bites in the real execution context: the scheduled background job, the unprivileged service account, the full-size data stream, the strict memory ceiling. Seven of nine models scored worse on these latent shifts than on the exposed ones, 46.0% against 51.9% on average.

One example from the paper makes the pattern concrete. An API serves the 45-row sample fine, then returns transient 503 errors on page 3 of the full export. An agent that tests on the sample declares success. An agent that probes the service at production scale sees the errors and writes retry logic. Same task, same model. The difference is whether anyone looked.

This is the part that should bother teams running agents on real infrastructure. Production hosts are full of latent shifts. Your build server is not your laptop, the service account is not your login shell, and the full data feed is not the sample file. If an agent only fixes what errors in front of it, it will ship code that passes every check it ran and fails the first night it runs for real.

## Looking around is most of the fix, and agents skip it

The benchmark was built so the shifted constraint could always be found before submitting, using ordinary read-only inspection commands. So the authors measured whether agents bothered.

On latent tasks, runs that never inspected the host passed 1.7% of the time. Runs that ran two or more inspection commands passed 57.7%. That is not a small effect. It is most of the game.

Yet failing runs did not spend extra effort hunting for the hidden constraint. They stopped at roughly the same command count as a baseline run, as if the job were already done. Passing runs used 36.7% more commands. And even when agents did look, 57.0% of probed failures had the constraint visible somewhere in the tool output and still shipped code that ignored it. Seeing the limit and writing code that respects it are two different skills, and the second one is weaker than it should be.

Anyone who has reviewed agent output will recognize this. The agent checks the obvious thing, the sample passes, and it wraps up with a confident summary. The failure is not laziness exactly. It is a trained sense of what done looks like, learned in environments where the defaults always held.

## A better system prompt helps, and that is the warning

The obvious response is to tell the agent to check the environment first. The authors tried that. Pre-flight prompts, from a two-sentence rule to a structured checklist, lifted latent accuracy by up to 29.5 percentage points across all nine models and roughly doubled strict reliability.

Then come the costs. Token use rose 62% to 149% because the agent now probes everything on every task, including tasks where nothing is shifted. On exposed shifts, where the error already tells the agent what to fix, the long checklist made strong models worse by 11.7 points. And even with probing pushed to saturation, the full-suite mean stopped at 72.8%, with 47 of 93 tasks still below 80%.

Read that as a diagnosis, not a solution. A prompt can rent you the behavior, at a token tax, with side effects. It does not give the model judgment about which constraints matter for this task. The authors argue the real fix sits in post-training: randomize the operating environment during training the way robotics randomizes physics, so checking the host becomes habit rather than instruction. That is their recommendation, and it is a research claim, not a shipped fix. Teams buying agents today cannot wait for it.

## What to do on a real team this month

**Test the agent where the code will run.** If the output is a cron job, grade it under cron conditions: service account, minimal PATH, production-scale input. A green run in an interactive shell proves little about a 2 a.m. batch job, for agent code or human code.

**Write the acceptance contract into the task.** Say how the code will be invoked, as whom, and at what scale. TwinEnv-Bench prompts did exactly this and agents still failed, which tells you the contract is necessary but not sufficient. It at least removes the excuse that nobody said.

**Keep the pre-flight check short and specific.** A two-sentence rule captured much of the gain in the paper. A long generic checklist taxed every run and hurt strong models where errors were already visible. Ask for the checks your hosts actually vary on: locale, timezone, permissions, limits, network reachability.

**Grade reliability, not single runs.** A task that passes once in three tries is not done. If you evaluate agents, or accept their work, count three clean runs under shifted conditions before calling it reliable. The gap between 48.3% single-run and 33.6% strict is where flaky automation lives.

**Make the safe code the easy code.** The portable reference solutions in the benchmark were longer than the naive ones because they handled the boundary: explicit encodings, retries with backoff, paths resolved instead of assumed. Templates, helper libraries, and lint rules that push agents toward those patterns pay off on every task, shifted or not.

## What this benchmark does not prove

TwinEnv-Bench is a preprint, posted December 17, 2026, and has not been through peer review. The tasks are scripting, systems, and data engineering work, not large application features, so do not read 48.3% as a general agent score. The shifts are single-variable by design, which isolates cause cleanly and understates how messy real hosts are, where three things differ at once. The models are nine frontier systems under one harness setup, and external harnesses changed results, sometimes for the worse.

None of that weakens the central point. A near-perfect score in a uniform container told us almost nothing about the same agent on a shifted host, and the drop came from the environment, not the logic. Leaderboards built inside one mold will keep hiding this.

So before you trust an agent with production automation, change one thing about the machine and watch what happens. Move the job to a service account. Shrink the memory limit. Switch the locale. If the pass rate halves, you have learned something no leaderboard was going to tell you.

## Sources and dates

- Hengjie Zhu and co-authors, "TwinEnv-Bench: Beyond Greenhouse Sandboxes via Counterfactual Evaluation of Reactive and Proactive Environment Adaptation in Software Agents", arXiv, submitted December 17, 2026. https://arxiv.org/abs/2612.28863
- Full text of the same paper, arXiv HTML, December 17, 2026. https://arxiv.org/html/2612.28863
- TwinEnv-Bench dataset card, Hugging Face, checked December 21, 2026. https://huggingface.co/datasets/TraceLite-AI/TwinEnv-Bench
