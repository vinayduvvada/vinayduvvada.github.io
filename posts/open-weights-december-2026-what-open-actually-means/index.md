# Open Weights, December 2026: What 'Open' Actually Means

![Open Weights, December 2026: What 'Open' Actually Means](./cover.svg)

Between December 1 and December 4, 2026, five open-weight models shipped: Amazon Ergo on December 1, OpenEuroLLM Prelude 9B on December 2, MiniMax M4 and Ai2 Molmo 3 on December 3, and Alibaba Qwen4-35B-A3B on December 4.

Every announcement used the word open. That is where the agreement ends. One model shipped weights, data, code, and training logs. One shipped weights with the training code still marked coming soon. One shipped an API and a promise. One shipped weights under a custom license with a revenue condition attached. Headlines make open weights look like the default. Trying to download something shows how wide the gap is.

## The week in five releases

**Amazon Ergo, December 1.** A 1.1-trillion-parameter mixture-of-experts reasoning model, about 55 billion parameters active per token, with a one-million-token context window. Amazon publishes the weights on Hugging Face and serves the model on Bedrock at $1 per million input tokens and $3 per million output tokens. Knowledge cutoff: May 2026.

**OpenEuroLLM Prelude 9B, December 2.** The smallest model of the week and the most complete release. A 9.095-billion-parameter dense text-only base model, 36 layers, with a 262,144-token context window. It was trained from scratch on the Leonardo supercomputer at CINECA, using 1,024 GPUs and roughly 10 trillion tokens across 35 languages.

**MiniMax M4, December 3.** The largest model of the week and the furthest from an ordinary developer. A natively multimodal mixture-of-experts model with 2.74 trillion total parameters, 66 billion active per token, and a one-million-token context window. It is available only through the API, at $0.80 per million input tokens and $3.10 per million output tokens. Weights are promised within a few weeks.

**Ai2 Molmo 3, December 3.** An open-weight vision-language family in 4B and 8B sizes, built for 3D understanding and spatial reasoning. The weights are downloadable now under Apache 2.0, and the hardware bar is modest: 16GB of VRAM for the 4B model, 24GB for the 8B. The training code read "Code coming soon" at launch.

**Alibaba Qwen4-35B-A3B, December 4.** The first open-weight model from the Qwen4 family, a multimodal mixture-of-experts model with about 56 billion total parameters and only 3.8 billion active per token, a one-million-token context window, and an Apache 2.0 license. On Qwen Cloud it lists at $0.06 per million input tokens and $0.36 per million output tokens.

## What each model actually shipped

| Item | Ergo (Dec 1) | Prelude 9B (Dec 2) | M4 (Dec 3) | Molmo 3 (Dec 3) | Qwen4-35B-A3B (Dec 4) |
|---|---|---|---|---|---|
| Scale | 1.1T MoE, 55B active | 9.095B dense | 2.74T MoE, 66B active | 4B / 8B | ~56B MoE, 3.8B active |
| Weights downloadable | Yes | Yes | No, promised in weeks | Yes | Yes |
| Training data | Not public | Public, annealing data pending | Not public | 11 datasets, pending at launch | Not public |
| Training code | Not public | Public | Not public | Coming soon at launch | Not public |
| Training logs | Not public | Public (W&B) | Not public | Not public | Not public |
| License | Custom open-weights license | Apache 2.0 | Not published | Apache 2.0, with research-use guidance | Apache 2.0 |
| Usable today via | Bedrock API or self-host | Local run or fine-tuning | API only, $0.80 / $3.10 per MTok | Local run, 16GB / 24GB VRAM | API or local run |

![What each December 2026 open-weight release actually shipped](./openness-checklist.svg)

Ranked by openness, the five models run in the opposite order to their size: the largest, M4, is the most closed, and the smallest, Prelude 9B, the most open. That inversion is the story of the week.

## Open is a checklist now, not a label

Until recently, "open model" meant downloadable weights under Apache 2.0 or a similar license. That definition no longer fits. The same label now covers an API-first launch with weights promised later, a weights release with training code trailing behind, and a full release with training logs included. The useful question is no longer "is it open" but "open in what, exactly." Check five items: weights, license, data, code, logs.

The license column deserves the most attention. Apache 2.0 is the straightforward case: run it, fine-tune it, ship it. Ergo's weights are under a custom Amazon Ergo Open-Weights License, not Apache 2.0. One condition matters for hosted services: if your business exposes the model as a service and your aggregate gross revenue exceeds US$20 million in any consecutive 12-month period, you need a separate written agreement with Amazon first.

Molmo 3 shows a subtler catch. The weights are Apache 2.0, but the model is intended for research and educational use, and some third-party training data is limited to academic and non-commercial research. The weights license and the data terms are two different things.

Prelude 9B is the only release where the completeness claim holds up: base model, pre-anneal and post-anneal checkpoints, intermediate checkpoints, training data, training configuration and code, Weights and Biases training logs, and the evaluation framework and scores, all under Apache 2.0. Only the final annealing data was still marked coming soon. But complete does not mean ready to use. Prelude 9B is a pure base model with no instruction tuning, alignment, or safety filtering, and knowledge that stops at the end of 2025.

## Scale and downloadability have come apart

The second lesson of the week is that total parameter count and practical openness now move in opposite directions. Even if M4's weights shipped today, 2.74 trillion parameters would need more than 1.4 terabytes of storage at 4-bit precision, before any KV cache or working memory. Prelude 9B, at 9 billion parameters, fits on a single consumer GPU for fine-tuning. M4's realistic entry point is the API. Prelude 9B's is local fine-tuning.

Watch the active parameter count, not the total. MoE models activate only a fraction of their experts per token, so the headline number is mostly a storage and memory story. Ergo is 1.1 trillion total but about 55 billion active. Qwen4-35B-A3B is about 56 billion total but only 3.8 billion active, which is why it can run locally and price its API at $0.06 per million input tokens. A 1.1-trillion-parameter checkpoint is not a 55-billion-parameter download.

Hardware is part of the story too. M4's blog is largely about squeezing compute out of non-Nvidia chips, with MSA2 sparse attention and MFlashKV moving most of the KV cache to SSDs.

## Read the benchmarks like a skeptic

Every benchmark number in this post is vendor-reported, and that label matters more this week than usual. M4's claim of leading on 27 of 30 benchmarks comes from MiniMax's own technical report, with no third-party reproduction, and the comparison group excludes closed models. Molmo 3's depth-test wins come from Ai2's own evaluations, several on benchmarks Ai2 built itself. These numbers answer the questions the vendor chose to ask, and say nothing about the ones they did not.

Ergo's table is more useful because Amazon published the comparison rows, and the picture is mixed. On DeepSWE, Ergo scores 74.2 pass@1 against 77.9 for Kimi K3.1 Pro and 71.3 for Opus 5.5: competitive, not highest. On Terminal-Bench 4.0 it scores 46.2 against 63.3 for Kimi K3.1 Pro. On its own internal FMR-Bench suites it looks stronger, but those are Amazon's own held-out tasks.

Molmo 3 shows the same pattern in the other direction. On Depth-Eval, Molmo 3 8B scores 83.0 against 62.0 for Gemini 4 Argon. On 3D MVP-Eval it scores 66.6 against 12.3 for GPT-6 Astra. But on PixMoPoints-Eval2 pointing it scores 86.8 F1, behind Gemini 4 Argon's 89.0. A model can lead on the tests its maker built and trail on the ones it did not. Never pick a model from one benchmark.

The most interesting number of the week is not a benchmark score. It is a cost. On the DualEntry Accounting AI Benchmark, Qwen4-35B-A3B scored 80.2 percent, the same as Claude Sonnet 5.5, at $0.0013 per task. Sonnet 5.5 costs $0.217 per task, about 167 times as much. Accuracy per dollar is the metric to watch as open models get cheaper.

## A checklist before you build on an open model

**Check the five items.** Weights, license, data, code, logs. Note what is missing and when, if ever, it is promised. A promised weight release is not a weight release.

**Read the license for your use case.** Apache 2.0 and a custom open-weights license are not the same thing. Check for revenue thresholds on hosted services and data-use restrictions, and check the training data terms separately from the weights.

**Check the size against your hardware.** Total parameters decide storage and memory. Active parameters decide compute per token. A trillion-parameter checkpoint is a datacenter artifact. A 4B or 9B model is a laptop artifact.

**Run your own evaluation.** Vendor benchmarks are a starting point, not a verdict. Measure accuracy, latency, and cost per finished task on a sample of your own tasks, counting retries and failed attempts.

**Price the API against self-hosting honestly.** Bedrock at $1 per million input tokens may be cheaper than self-hosting a trillion-parameter checkpoint once GPU rental, engineering time, and power are counted. At very large volumes, self-hosting may win.

## What to build on

The first week of December 2026 did not settle what open means. It showed that the word now covers at least four different practices, from a full training pipeline to an API with a promise. M4 is the biggest model of the week and the least open. Prelude 9B is the smallest and the most open. The contest is about who actually delivers what they promised, and whether what they delivered fits the way you want to build.

A 9B model with full training records is a fine-tuning foundation. A 4B vision model that runs on 16GB of VRAM is a robotics perception backbone today. A 35B MoE that matches a frontier model at one one-hundredth of the cost is a real option for production workloads. Judge each one by the checklist and build on the one whose openness matches your plan.

## Sources and dates

- December 2026 AI model releases, live tracker, updated Dec 7, 2026: https://af.net/realtime/ai-model-releases-december-2026/
- Amazon Ergo review, sources checked Dec 1, 2026: https://decentralised.news/amazon-ergo-ai-model-review-2026
- M4, Molmo 3, Prelude 9B: one week, three ways to be open, checked Dec 6, 2026: https://synapsewire.com/en/posts/december-open-weight-week-m4-molmo3-prelude-2026/
- Qwen4-35B-A3B benchmarks, price and hardware, updated Dec 4, 2026: https://i10x.ai/news/qwen4-35b-a3b-open-model-benchmarks-price-hardware
- Alibaba Qwen4-35B-A3B on the DualEntry Accounting AI Benchmark, Dec 5, 2026: https://www.morningstar.com/news/business-wire/20261205294460/alibabas-qwen4-35b-a3b-is-the-cheapest-model-on-the-dualentry-accounting-ai-benchmark-matching-claude-sonnet-55-at-1167th-of-the-cost
