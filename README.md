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
[![GitHub stars](https://img.shields.io/github/stars/dhyegocalota/akasha?style=flat&cacheSeconds=3600)](https://github.com/dhyegocalota/akasha)
[![MCP first](https://img.shields.io/badge/MCP-first-8fd3ff)](docs/connect-your-ai.md)
[![Cloudflare Workers](https://img.shields.io/badge/runs%20on-Cloudflare%20Workers-f38020)](docs/architecture.md)
[![invite only](https://img.shields.io/badge/sign--up-invite%20only-ff5c8a)](docs/adr/0005-invite-only-sign-up-with-passkeys-and-no-email.md)
[![made in Brazil](https://img.shields.io/badge/made%20in-Brazil%20🇧🇷-009c3b)](https://github.com/dhyegocalota)

</p>

## 📊 Benchmarks at a glance

| Benchmark | akasha | Raw files + `grep` | [ai-memory](https://github.com/akitaonrails/ai-memory) |
|---|---|---|---|
| Recall, 60 questions on a real archive (max 120) | **109** | 107 | 102 |
| Recall, 20 held-out questions (max 40) | 31 | **34** | 33 |
| Hallucinations in 80 answers | **2** | 4 | 3 |
| Questions from restricted boxes (mean, max 2) | **1.87** | 1.74 | 1.61 |
| Trap questions answered "not in memory" | 13 / 13 | 13 / 13 | 13 / 13 |

| Classifier, 26 labelled items in Portuguese | Dangerous errors | US$ per 1k |
|---|---|---|
| akasha rules + Jev verifier | **0** | **0.04** |
| Best hosted LLM (GLM 5.3 Flash) | **0** | 0.12 |
| Claude Haiku 5.5 | 3 | 0.37 |

One blind judge, three arms, the same corpus and model (Claude Sonnet). Judge variance is about ±2 points, so the recall rows are parity with the raw archive. Details: [recall](docs/recall-benchmark.md) · [classifier](docs/benchmarks.md).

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
- 🤖 **The AIs you already pay for do the hard part.** Reading, transcribing and understanding happen inside Claude and Grok, on your subscription. The server only validates, verifies and remembers, for cents a month.
- 🪶 **Nothing is forgotten, nothing is invented.** Every fact keeps its source. What an AI proposes stays *proposed* until you accept it. Sensitivity can only go up, never down.

## ✨ What it does

- 📥 **Anything in, through the AIs you already use.** Meet transcripts, photos, PDFs, voice notes, WhatsApp exports: Claude or Grok reads it and calls `remember` with the text and what it understood.
- 🧭 **A graph of your life.** People and their aliases, facts with a start and an end, dates, and the promises you made, every one linked to the source it came from.
- 🎭 **Agents with a role.** `mentor`, `legal`, `finance`, `health`, `content`, `chief_of_staff`: each sees only the domains and the sensitivity its role allows. You, as `owner`, see everything.
- 🛡️ **A second opinion on every memory.** A raise-only sensitivity floor, prompt-injection flags, and the [Jev](https://typesafe.ai) verifier pointing out where it disagrees with the AI that filed it.
- 🔍 **Ask it anything.** `search`, `read_source`, `timeline`, `person`, `open_commitments`: your agents start each conversation already knowing.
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

- 🛰️ **One outbound call.** When `TYPESAFE_API_KEY` is set, the first 90,000 characters of every text you remember are sent to [TypeSafe](https://typesafe.ai) so the Jev verifier can check the classification. Nothing else leaves the server.
- 🔕 **Opt out by leaving the key unset.** Verification is switched off, nothing is sent, and every memory carries `verifier_unavailable`. The rules floor still applies.
- 🧾 **No content in logs or audit.** The verifier answer only flags; it never rewrites a memory.

## 🚀 Get started

akasha is **invite-only**. Ask the person who runs your akasha for an invite link, open it, and create a passkey: no password, no email.

Or **run your own** on your Cloudflare account. Paste this into your coding agent and approve the logins it asks for:

```text
Self-host akasha: follow https://raw.githubusercontent.com/dhyegocalota/akasha/main/docs/runbooks/self-host-with-an-agent.md end to end on my Cloudflare account, and stop only to ask me for logins, payments and secrets.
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

We migrated one person's real archive into akasha with the product's own import: 920 sources, 833 media files, 0 missing, and a lossless round trip. Then we asked 80 questions about that person's life. One AI read the raw files with `grep`. One used only akasha. One used [ai-memory](https://github.com/akitaonrails/ai-memory) loaded with the same texts, set up the way its README recommends. A blind judge saw the three answers under shuffled labels and scored each from 0 to 2.

| | Raw files + grep | ai-memory | akasha |
|---|---|---|---|
| Score, 60 questions | 107 / 120 | 102 / 120 | **109 / 120** |
| Score, 20 held-out questions | **34 / 40** | 33 / 40 | 31 / 40 |
| Hallucinations (80 answers) | 4 | 3 | **2** |
| People and relationships (mean) | 1.8 | 1.6 | **1.9** |
| Change over time (mean) | **1.7** | 1.5 | **1.7** |
| Synthesis across files (mean) | **1.7** | 1.5 | **1.7** |
| Questions from restricted boxes (mean) | 1.74 | 1.61 | **1.87** |
| Trap questions answered "not in memory" | 13 / 13 | 13 / 13 | 13 / 13 |

akasha matches a full local copy of the archive, leads on people and on restricted boxes, and answers from any MCP client, with boxes, roles and passkey-locked restricted areas. The held-out set is where it still trails, mostly on reading: the agent opens fewer sources than the question needs. We got here by tracing every call and classifying every miss. Query-guided reading took akasha from 106 to 111 against the same judge. [Method, history and caveats](docs/recall-benchmark.md).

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

- 🗂️ **Review inbox:** accept or reject what your AIs proposed, in one place.
- 🔗 **Relations between people**, not just facts about them.
- 🧠 **Embeddings** beside full-text search, for questions in your own words.
- 🎙️ **Native intake** for audio and scans when no AI is in the loop.

## 🤝 Contributing

To get ready to contribute, paste this into your coding agent:

```text
Set up akasha for development: follow https://raw.githubusercontent.com/dhyegocalota/akasha/main/docs/runbooks/set-up-for-development.md until pnpm verify is green, and stop only to ask me for logins.
```

<details>
<summary>Do it by hand</summary>

```bash
git clone https://github.com/dhyegocalota/akasha.git && cd akasha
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
