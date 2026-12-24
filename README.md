<p align="center">
  <a href="https://akasha.dhyegocalota.com.br">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
      <img src="docs/brand/logo-light.svg" alt="akasha" width="320">
    </picture>
  </a>
</p>

<p align="center">
  <strong>🌌 The memory of everything you are.</strong><br>
  A private first brain you and your AI agents share. Claude and Grok file what you live; every agent you use remembers it.
</p>

<p align="center">

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/ruler96/akasha?style=flat&cacheSeconds=3600)](https://github.com/ruler96/akasha)
[![MCP first](https://img.shields.io/badge/MCP-first-8fd3ff)](docs/connect-your-ai.md)
[![Cloudflare Workers](https://img.shields.io/badge/runs%20on-Cloudflare%20Workers-f38020)](docs/architecture.md)
[![invite only](https://img.shields.io/badge/sign--up-invite%20only-ff5c8a)](docs/adr/0005-invite-only-sign-up-with-passkeys-and-no-email.md)
[![made in Brazil](https://img.shields.io/badge/made%20in-Brazil%20🇧🇷-009c3b)](https://github.com/dhyegocalota)

</p>

## 📊 Benchmarks at a glance

| Benchmark | akasha | Raw files + `grep` | [ai-memory](https://github.com/akitaonrails/ai-memory) |
|---|---|---|---|
| Recall, 100 questions on a real archive (max 200) | 176 | **177** | 166 |
| Hallucinations in 100 answers | **1** | 3 | **1** |
| Questions from restricted boxes (mean, max 2) | 1.72 | **1.74** | 1.60 |
| Tool calls per question | **3.4** | 4.5 | 4.3 |

| Classifier, 26 labelled items in Portuguese | Dangerous errors | US$ per 1k |
|---|---|---|
| akasha rules + Jev verifier | **0** | **0.04** |
| Best hosted LLM (GLM 5.3 Flash) | **0** | 0.12 |
| Claude Haiku 5.5 | 3 | 0.37 |

One blind judge scored all answers together, under shuffled labels, on the same corpus and model (Claude Sonnet). Judge variance is about ±2 points, so akasha and the raw archive are at parity. Details: [recall](docs/recall-benchmark.md) · [classifier](docs/benchmarks.md).

## 🌌 Why "akasha"

In Sanskrit, **ākāśa** is the fifth element: the sky, the space between things, the one element that holds all the others. Later traditions imagined the **Akashic records**, a memory woven into the fabric of the cosmos, where every thought, word and feeling that ever happened is kept, and nothing is lost.

Nobody has to believe in a cosmic archive to love the idea.

Your life today is scattered across a hundred places: a meeting transcript here, a voice note there, a screenshot of a conversation, a PDF from your lawyer, a promise you made at dinner and forgot by Monday. Your AI assistants are brilliant, and amnesiac. Every chat starts from zero.

**akasha is the space between them.** One private memory, yours, that every AI you use can read from and write to. Claude reads the PDF, Grok listens to the voice note, and both file what they learned in the same place: the people in your life, the facts about them, the dates, the promises you made. Your mentor agent sees your mind and your relationships; your legal agent sees your contracts and never your therapy notes. Each memory is a star. The graph is the constellation.

It is not a *second* brain, a backup of notes you will never reread. It is a **first brain**: the place where your life is up to date, so that you, and every agent that works for you, start each conversation already knowing.

> *"The cosmos is within us. We are made of star-stuff. We are a way for the universe to know itself."*
> — Carl Sagan, *Cosmos*

Three beliefs shape it:

- 🔐 **Yours, physically.** Every person gets their own database: not a row with your id on it, a separate one. Getting in takes an invite and a passkey: no passwords, no email links.
- 🤖 **The AIs you already pay for do the hard part.** Reading, transcribing and understanding happen inside Claude and Grok, on your subscription. The server validates, verifies and remembers, and reads the files an AI does not, for cents a month.
- 🪶 **Nothing is forgotten, nothing is invented.** Every fact keeps its source. What an AI proposes stays *proposed* until you accept it. Sensitivity can only go up, never down.

## ✨ What it does

- 📥 **Anything in, through the AIs you already use.** Meet transcripts, photos, PDFs, voice notes, WhatsApp exports: Claude or Grok reads it and calls `remember` with the text and what it understood.
- 🧭 **A graph of your life.** People and their aliases, facts with a start and an end, dates, and the promises you made, every one linked to the source it came from.
- 🎭 **Agents with a role.** `mentor`, `legal`, `finance`, `health`, `content`, `chief_of_staff`: each sees only the domains and the sensitivity its role allows. You, as `owner`, see everything.
- 🛡️ **A second opinion on every memory.** A raise-only sensitivity floor, prompt-injection flags, and the [Jev](https://typesafe.ai) verifier pointing out where it disagrees with the AI that filed it.
- 🔗 **Relations between people.** Relationships between people, with dates and evidence, and the same person linked across boxes.
- 🎙️ **Native intake for audio and scans.** Documents, images and audio are read on Workers AI, and video, long audio and scanned PDFs are prepared by a Cloudflare Container, so no client AI has to be in the loop.
- 🔍 **Ask it anything.** Hybrid search (keywords plus embeddings, so questions in your own words work), `read_source`, `timeline`, `person`, `open_commitments`: your agents start each conversation already knowing.
- 🪙 **Cents a month.** One Worker, one Durable Object per person, a verifier that costs US$ 0.04 per thousand memories. [See the benchmark](docs/benchmarks.md).

## 🧭 How it works

```mermaid
flowchart LR
  you((🧑 you)) -->|drop a PDF, a photo, a voice note| ai[🤖 Claude · Grok]
  ai -->|remember: text + proposed classification| mcp[⚡ akasha MCP]
  mcp -->|floor · injection · Jev verifier| brain[(🌌 your brain<br/>one Durable Object, only yours)]
  agents[🎭 mentor · legal · finance · health] -->|search · timeline · person| mcp
  brain --> mcp
```

Every request carries an OAuth token that lasts 15 minutes and names one person and one role. Only the routing module can open a brain, and only the brain the token names. [Architecture](docs/architecture.md) · [decisions](docs/adr/README.md).

## 🔐 Privacy

<!-- generated:processors -->
- **TypeSafe** (api.typesafe.ai): receives the first 90,000 characters of each text the Jev verifier checks, with its questions on domain, sensitivity and injection; only when `TYPESAFE_API_KEY` is set: on `remember`, on imported items that set `verify`, on `verify_sources`, and on the text extracted from media when verification was asked for that source.
- **Cloudflare Workers AI** (your Cloudflare account, through its AI binding): receives document, image and audio bytes to read, and the text of every source chunk and every search query to embed; when a document, image or audio file is read, when a source chunk is embedded, and on every search.
- **Cloudflare Containers** (your Cloudflare account, through the media container binding): receives the original bytes of video, long audio, scanned PDFs, HEIC, TIFF and oversized images to prepare as renditions; only for media that needs preparation.
- **OpenRouter** (openrouter.ai): receives the text of each eligible source, with CPF, CNPJ, phone numbers and long digit runs replaced, one window of it per call, with the edge extraction prompt; only when `OPENROUTER_API_KEY` is set: on eligible sources of boxes that are neither intimate nor secret, after they are imported or remembered.
<!-- /generated:processors -->

<!-- generated:sign-in-redirects -->
Sign-in redirects allowed to: `claude.ai`, `claude.com`.
<!-- /generated:sign-in-redirects -->

- 🔕 **Opt out of TypeSafe by leaving the key unset.** Verification is switched off, nothing is sent to TypeSafe, and every memory carries `verifier_unavailable`. The rules floor still applies.
- 🧾 **No content in logs or audit.** The verifier answer only flags; it never rewrites a memory.
- 💻 **The [CLI](docs/cli.md) talks only to your akasha server.**

## 🚀 Get started

akasha is **invite-only**. Ask the person who runs your akasha for an invite link, open it, and create a passkey: no password, no email.

Or **run your own** on your Cloudflare account. Paste this into your coding agent and approve the logins it asks for:

```text
Self-host akasha: follow https://raw.githubusercontent.com/ruler96/akasha/main/docs/runbooks/self-host-with-an-agent.md end to end on my Cloudflare account, and stop only to ask me for logins, payments and secrets.
```

<details>
<summary>Do it by hand</summary>

Follow the [self-host runbook](docs/runbooks/self-host-with-an-agent.md) step by step.

</details>

## 🤖 Connect your AI

- **Claude app:** Settings → Connectors → Add custom connector → `https://<your-akasha>/mcp`, then sign in with your passkey and pick a role.
- **Claude Code:**

  ```bash
  claude mcp add --transport http akasha https://<your-akasha>/mcp
  ```
- **Grok Bot:** add the same URL as a connector in a routine.

Ready-to-paste instructions for a Claude Project and a Grok routine: [connect your AI](docs/connect-your-ai.md).

## 🧪 Benchmarks

### 🧠 Recall on a real archive

Round 7 asks 50 questions about people: who belongs to whom, the path between two people, ties to organizations, how a relationship changed over time, and traps where the right answer is "not in memory". 27 of them have a restricted box as their primary source. The archive is the same as round 6: one person's real archive, 920 sources, migrated with the product's own import.

Four arms answer every question with Claude Sonnet, in batches of 10. One blind judge scores all four answers together under shuffled labels, from 0 to 2 per question, out of 100.

- **Raw files + grep:** the full archive on disk.
- **ai-memory 3.7.5:** loaded with the same texts.
- **akasha before unified entities:** the build before the entity cutover.
- **akasha now:** current main, after the cutover to unified entities (1,052 entities merged into 972, with 80 redirects).

| | Raw files + grep | ai-memory | akasha before | akasha now |
|---|---|---|---|---|
| Score, 50 questions (max 100) | 86 | 88 | 89 | **92** |
| Hallucinations (50 answers) | 2 | **0** | **0** | **0** |
| Questions from restricted boxes (mean, max 2) | 1.63 | 1.67 | 1.70 | **1.78** |
| Tool calls per question | **2.78** | 4.78 | 2.88 | 3.24 |
| Path between two people (mean, max 2) | 1.30 | 1.90 | 1.70 | **2.00** |
| Ties to organizations (mean, max 2) | 1.80 | 1.80 | 1.80 | **1.90** |

The entity cutover adds 3 points over the build before it. That is just over the judge's ±2 points of run-to-run variation, so read it as a small gain, not a proven one. ai-memory and the earlier akasha build are within that variation. The local brain used for this round holds about 160 relationship edges, against thousands in production, so it is a worst case for akasha on relationship questions. [Method, history and caveats](docs/recall-benchmark.md).

#### Earlier round: 100 general questions

We migrated one person's real archive into akasha with the product's own import: 920 sources, 833 media files, 0 missing, and a lossless round trip. Then we asked 100 questions about that person's life. One AI read the raw files with `grep`. One used only akasha, with hybrid search: keyword matching plus a vector leg over the full text, embedded on Workers AI. One used [ai-memory](https://github.com/akitaonrails/ai-memory) loaded with the same texts. A blind judge saw the answers under shuffled labels and scored each from 0 to 2, out of 200.

| | Raw files + grep | ai-memory | akasha (hybrid) |
|---|---|---|---|
| Score, 100 questions (max 200) | **177** | 166 | 176 |
| Hallucinations (100 answers) | 3 | **1** | **1** |
| Questions from restricted boxes (mean, max 2) | **1.74** | 1.60 | 1.72 |
| Tool calls per question | 4.5 | 4.3 | **3.4** |

akasha is at parity with the raw archive, within the judge's ±2 points, and ahead of the previous akasha build, which scored 165. Search now finds the right source for a question more often: on 80 questions with known gold sources, recall@20 rose from 74.7% to 85.2% and MRR from 0.50 to 0.65. Search is slower than the other arms per call: in the round 6 trace, a search took a median of 306 ms and a p95 of 1,021 ms end to end in local dev, mostly the remote embedding of the question. The ranking itself takes 8 ms at the median. ai-memory took 123 ms per call. The arms' answers come from earlier fresh runs; they were judged together with the hybrid answers, blind. [Method, history and caveats](docs/recall-benchmark.md).


### 🏷️ Classifier

We measured 14 hosted models, a rules baseline and the Jev hybrid on 26 labelled items, in Portuguese. The safety-critical number is **dangerous errors**: intimate or secret memories classified as harmless.

| Strategy | Domain F1 | Dangerous errors | Latency | US$ per 1k |
|---|---|---|---|---|
| Rules + Jev verifier | 0.85 | **0** | 0.18 s | **0.04** |
| GLM 5.3 Flash | 0.84 | **0** | 12 s | 0.12 |
| GPT-6 Luna | 0.85 | 2 | 10 s | 0.15 |
| Claude Haiku 5.5 | 0.83 | 3 | 22 s | 0.37 |

That is why sensitivity can only go up, and why the AI that files a memory never gets the last word on how private it is. [Full results and caveats](docs/benchmarks.md).

## 🛰️ Where it's going

- 🗂️ **Review inbox:** one place to accept or reject what your AIs proposed. Today the owner does it with `review_fact`, `review_relationship` and `accept_facts`.

## 🤝 Contributing

To get ready to contribute, paste this into your coding agent:

```text
Set up akasha for development: follow https://raw.githubusercontent.com/ruler96/akasha/main/docs/runbooks/set-up-for-development.md until pnpm verify is green, and stop only to ask me for logins.
```

<details>
<summary>Do it by hand</summary>

```bash
git clone https://github.com/ruler96/akasha.git && cd akasha
bash .agents/hooks/doctor.sh
pnpm install --frozen-lockfile
pnpm verify all
```

</details>

Built by people and coding agents under one process: [HARNESS.md](.claude/HARNESS.md), [AGENTS.md](AGENTS.md).

[Contributing](.github/CONTRIBUTING.md) · [Security](.github/SECURITY.md) · [Code of conduct](.github/CODE_OF_CONDUCT.md)

## 📜 License

[AGPL-3.0](LICENSE). Contributions come under the [Contributor License Agreement](.github/CLA.md).

Made with ✨ in Brazil by [Dhyego Calota](https://github.com/dhyegocalota).
