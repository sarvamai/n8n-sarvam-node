# n8n-nodes-sarvam

[![npm version](https://img.shields.io/npm/v/n8n-nodes-sarvam.svg)](https://www.npmjs.com/package/n8n-nodes-sarvam)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE.md)
[![n8n community node](https://img.shields.io/badge/n8n-community%20node-ff6d5a)](https://www.npmjs.com/package/n8n-nodes-sarvam)

This is an n8n community node for [Sarvam AI](https://sarvam.ai) — Indian language AI APIs for transcription, speech synthesis, and chat across 22+ Indian languages.

## Installation

Follow the [n8n community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

In n8n, go to **Settings > Community Nodes** and install:

```
n8n-nodes-sarvam
```

## Authentication

You need a Sarvam AI API key. Get one from the [Sarvam AI Dashboard](https://dashboard.sarvam.ai) after signing up. You receive ₹1000 free credits on signup.

In n8n, create a new **Sarvam AI API** credential and paste your API key.

## Operations

### Speech

| Operation | Description |
|---|---|
| **Speech to Text** | Transcribe audio files with multiple modes — transcribe, translate to English, transliterate (roman), code-mixed, and verbatim. Uses Saaras V4 by default (adds key term prompting); Saaras V3 is selectable |
| **Text to Speech** | Convert text to natural-sounding speech with Bulbul V4 Flash (default, 200+ persona voices) or Bulbul V3 (37 voices) |

### Chat

| Operation | Description |
|---|---|
| **Complete** | Generate chat completions through Sarvam's Chat Completion V2 API (`/v2/chat/completions`), with optional reasoning control |

### Chat models

| Model | ID | Context | Reasoning Effort |
|---|---|---|---|
| Sarvam 105B (default) | `sarvam-105b` | 128K | Low, Medium, High, or Disabled |
| Sarvam 105B Conversations | `sarvam-105b-conversations` | 32K | None (never reasons) |
| GLM 5.3 | `glm5.3` | 1M | Low, High (node default), Max (can't be disabled) |
| GLM 5.3 Flash | `glm5.3-flash` | 1M | Low, High, Max (can't be disabled) |
| Gemma 4 31B | `gemma4` | 262K | Low, High, Max; off unless set |
| DeepSeek V4.1 Flash 1017 | `deepseekv4.1-flash-1017` | 1M | Low, Medium, High, Max, or Disabled |
| DeepSeek V4.1 Flash 1017 Interactive | `deepseekv4.1-flash-1017-interactive` | 1M | Low, Medium, High, Max, or Disabled |
| DeepSeek V4.1 Flash 1214 | `deepseekv4.1-flash-1214` | 1M | Low, Medium, High, Max, or Disabled |
| Qwen 3.8 27B | `qwen38-27b` | 262K | Low, Medium, High, Max (all think the same), or Disabled |

**GLM 5.3 defaults:** the API's own defaults for GLM 5.3 (Max reasoning, 2,048-token cap) spend the whole cap on thinking and return empty answers. So the node sends `high` when Reasoning Effort is **Auto**, and 16,384 when **Max Tokens** is not set; each applies on its own, so picking **Max** still gets 16,384 unless you set Max Tokens. High usually finishes in a few thousand tokens, but on large coding tasks it can still think through the whole cap and return an empty answer: pick **Low** or raise **Max Tokens**.

The node checks the Reasoning Effort against the model before sending the request. Reasoning tokens count toward **Max Tokens** and are billed as output tokens. See [Sarvam's model list](https://docs.sarvam.ai/api/token-factory/models) for prices.

A model ID set by an expression (rather than picked from the list) is not checked: the node sends the Reasoning Effort as set, and the API returns an error if the model rejects it.

## Upgrading to 0.3.0

0.3.0 moves **Chat → Complete** to Sarvam's Chat Completion V2 API (`/v2/chat/completions`). Speech to Text and Text to Speech are unchanged. Breaking changes for existing chat workflows:

- **Wiki Grounding is removed.** `/v2` rejects the `wiki_grounding` field. Workflows that set it still run; the option is ignored.
- **Reasoning Effort is checked against the model** before the request is sent. A level the model doesn't accept (for example **Max** on Sarvam 105B, or **Disabled** on GLM) now stops the node with an error that lists the accepted levels. See the table above.
- **Replies are no longer capped at 2,048 tokens by default.** `/v1` stopped every reply at 2,048 tokens when **Max Tokens** was not set. `/v2` doesn't cap replies on most models, so they can be much longer and cost more. Add **Max Tokens** to control length and cost. Reasoning counts toward it, so leave room for the model to think: a small cap like 2,048 or 4,096 can return an empty answer from reasoning models on harder tasks. When you add **Max Tokens** in the node it now starts at 16,384 (0.2.x: 4,096).
- **The default reasoning level on Sarvam 105B is now `low`.** With Reasoning Effort left on **Auto (Model Default)**, the model uses its `/v2` default, `low`. 0.2.x labelled the default **Medium**. Set **Medium** explicitly to keep the old behaviour.

## Speech to Text Modes

| Mode | Description |
|---|---|
| **Transcribe** | Standard transcription in the original language |
| **Translate to English** | Translate speech from any Indic language to English |
| **Transliterate (Roman)** | Romanize speech to Latin script |
| **Code Mixed** | English words in English, Indic words in native script |
| **Verbatim** | Exact word-for-word transcription without normalization |

## Supported Languages

**Speech to Text (23 languages):** Assamese, Bengali, Bodo, Dogri, English, Gujarati, Hindi, Kannada, Kashmiri, Konkani, Maithili, Malayalam, Manipuri, Marathi, Nepali, Odia, Punjabi, Sanskrit, Santali, Sindhi, Tamil, Telugu, Urdu.

**Text to Speech (11 languages):** Bengali, English, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu.

**Chat:** Sarvam-105B is trained for Indian languages; the other models are open-weight models served by Sarvam.

## Publishing (maintainers)

Releases go to npm from **GitHub Actions** with [npm provenance](https://docs.npmjs.com/generating-provenance-statements/), per [n8n’s publishing rules](https://docs.n8n.io/integrations/creating-nodes/deploy/submit-community-nodes/).

1. On [npm](https://www.npmjs.com/), add **Trusted Publishers** for this package: GitHub Actions, repository `sarvamai/n8n-sarvam-node`, workflow **`publish.yml`**. Alternatively, store an **`NPM_TOKEN`** secret in GitHub (granular token with write access to this package).
2. Either:
   - **Tag the version already in `package.json`:** with `main` at the version you want (for example `0.1.6`), run `git tag 0.1.6 && git push origin 0.1.6`, **or**
   - **Interactive bump:** on `main`, run **`npm run release`** to bump the version, update the changelog, commit, tag, and push (nothing is published from your laptop).
3. Pushing a semver tag matching `*.*.*` triggers [`.github/workflows/publish.yml`](.github/workflows/publish.yml), which runs lint, build, and **`npm publish`** with provenance.

### Publish from your machine (interim)

For a **manual** publish while CI is sorted out, log in to npm (`npm login` or a valid `~/.npmrc` token), then from the repo root:

```bash
npm run lint && npm run build && RELEASE_MODE=true npm publish --provenance=false
```

That runs lint, build, then **`npm publish`** with **`RELEASE_MODE=true`** (so `prepublishOnly` passes) and **`--provenance=false`** (local publishes cannot satisfy `publishConfig.provenance` the way CI does). **n8n Cloud verification still expects** a GitHub Actions publish with provenance when you submit.

If **`npm whoami`** or publish returns **`401 Unauthorized`**, npm is using a **bad or revoked token** (or a stale line in an **`.npmrc`**). Run **`npm logout`**, delete any **`//registry.npmjs.org/`** auth lines in **`~/.npmrc`** and in **this repo’s `.npmrc`** if you created one, revoke the old token on [npmjs.com](https://www.npmjs.com/settings/~/tokens), then **`npm login`** or set a **new** granular write token. Do not commit **`.npmrc`** (it is gitignored).

Keep **`package.json` `version` and `nodes/` on `main` aligned** with what you intend to ship; the published tarball must match this repository.

If the **Publish** workflow shows provenance then **`E404` on `PUT …/n8n-nodes-sarvam`**: that response usually means **no publish permission** (not a missing package). Use **npm ≥11.5.1**, Node **≥22.14**, and a **`repository.url`** that matches this GitHub repo. For **Trusted Publishers (OIDC)** only: remove the **`environment: NPM_TOKEN`** line from [`.github/workflows/publish.yml`](.github/workflows/publish.yml) if you do not use that GitHub Environment (otherwise the job can fail before publish). Delete any unused **`NPM_TOKEN`** secret; the workflow uses **`NODE_AUTH_TOKEN=""`** with `registry-url` for OIDC (see [setup-node#1440](https://github.com/actions/setup-node/issues/1440)). For **token publish**, keep **`NPM_TOKEN`**. If that value is stored under **Settings → Environments → … → Environment secrets**, the workflow job must declare **`environment: <that-environment-name>`** (this repo uses **`NPM_TOKEN`**) or GitHub never injects the secret and you get **`ENEEDAUTH`**. Repository-level **Actions** secrets do not need `environment:`.

If the log shows **`NPM_TOKEN length: …`** but **`npm whoami` → 401**, the secret value is **not a valid npm credential** (revoked, expired, typo, or not **Read and write** for `n8n-nodes-sarvam`). Create a **new granular token** on [npmjs.com](https://www.npmjs.com/settings/~/tokens) while logged in as **`vinayak-sarvam`**, paste the full value into the **`NPM_TOKEN`** environment secret, and re-run the workflow. **`npm whoami`** in the log must succeed and print **`vinayak-sarvam`** before publish.

## Development

```bash
npm ci
npm run lint
npm test                                  # builds, then runs the unit tests in test/
npx @n8n/scan-community-package .        # n8n's verification scan of the local build
npm run dev                               # starts n8n with this node loaded
```

## Resources

- [Sarvam AI Documentation](https://docs.sarvam.ai)
- [API Reference](https://docs.sarvam.ai/api-reference-docs/introduction)
- [n8n Community Nodes](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE.md)
