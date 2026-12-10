---
description: "DeepSeek Search and Fetch API providers, their shared authentication and transport, endpoint configuration, and normalized results."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-deepseek-api

English | [中文](README.zh.md)

## Summary

This optional plugin registers `deepseek-search-api` and `deepseek-fetch-api`. Each operation sends one direct request with a DeepSeek API key. Search returns sources and Fetch returns page Markdown. The model-facing tools live in `dsh-tool-web`. [Messages search](../web-search-deepseek/README.md) is available as a separate provider.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin alongside `dsh-web` and [`dsh-deepseek-auth`](../../account/deepseek-auth/README.md). Select its provider IDs in YAML or in **Plugins → Web search and fetch**. The built-in profiles ship with direct HTTP fetch and let you opt into a search provider.

```yaml
- name: '@deepseek-ai/dsh-web'
  config:
    searchProvider: deepseek-search-api
    fetchProvider: deepseek-fetch-api
- name: '@deepseek-ai/dsh-deepseek-auth'
- name: '@deepseek-ai/dsh-web-deepseek-api'
  config:
    searchBaseURL: https://search.example.test/api/v1/tools
    searchApiKeyEnv: DEEPSEEK_SEARCH_API_KEY
```

| Field | Default | Meaning |
|---|---|---|
| `count` | `10` | Search API results per search, an integer from 1 to 50; a smaller `maxResults` on the request wins |
| `searchRequestsPerSecond` | `5` | Most Search requests this plugin instance sends in any one-second window, matching the service's 5 QPS limit; later searches wait, and the wait counts against the caller's timeout |
| `sendOriginalQuestion` | `true` | Send the triggering human prompt, cut to 128 characters, as the Search API's `ori_question` |
| `searchBaseURL` | omitted | Search API base including its path prefix; `/search` is appended. Set alone, `searchApiKeyEnv` defaults to `DEEPSEEK_API_KEY` ([authentication](#authentication)) |
| `searchApiKeyEnv` | omitted | Search API key reference. Set alone, `searchBaseURL` defaults to `https://api.deepseek.com/v1/tools` |
| `fetchBaseURL` | omitted | Fetch API base including its path prefix; `/fetch` is appended, with the same defaults |
| `fetchApiKeyEnv` | omitted | Fetch API key reference, with the same defaults |

Run the real API tests with `DEEPSEEK_API_KEY` and `DEEPSEEK_SEARCH_API_TEST_BASE_URL`; both are required, and the latter includes the API path prefix.

<a id="authentication"></a>
### Authentication

Each capability resolves its endpoint and credential from its current settings. A non-empty `*BaseURL` or `*ApiKeyEnv` configures an independent endpoint and key. The default base for an independent capability is `https://api.deepseek.com/v1/tools`, and its default reference is `DEEPSEEK_API_KEY`. Include the complete path prefix and omit the operation name.

Without independent settings the plugin uses the endpoint origin and key reference registered by the `deepseek-official` model adapter, with `/v1/tools` appended to the origin. Without that adapter it uses the official tools base and `DEEPSEEK_API_KEY`. The credential service takes precedence over the launch environment. Readiness checks key presence and excludes tools whose credentials are unavailable. Dispatch sends the resolved key in the Bearer authorization header.

### Results and failures

The Search API receives `query`, `count` (the configured count, or the request's smaller `maxResults`), `need_content: false`, and, unless `sendOriginalQuestion` is off, `ori_question`: the text of the initiating Session's latest human prompt with whitespace collapsed and cut to 128 characters. A search outside a Session or without such a prompt omits it. The provider maps `results[].snippet` as the display excerpt and `results[].summary` as the model-facing excerpt, and maps nullable `date` to optional `publishedAt`; `dsh-tool-web` caps each summary. An empty results array is successful. Fetch sends `url` and returns the original Markdown as a text body with HTTP status 200, because the API answers with an error status when the target yields no usable content. Its URL is the requested URL: the API reports no final redirected URL.

An invalid custom endpoint makes its provider unavailable. Missing credentials use `WEB_PROVIDER_CREDENTIAL_MISSING`, unresolved adapter settings use `WEB_PROVIDER_MISCONFIGURED`, and caller cancellation uses `WEB_ABORTED`. Transport, HTTP, and response validation failures use `WEB_PROVIDER_ERROR`. The transport rejects redirects before contacting the destination and reports endpoint or credential guidance. Each operation dispatches at most one request.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The [plugin](src/index.ts) uses `ctx.deepseekAuth` to resolve the key. The [Search provider](src/search.ts) validates JSON, the [Fetch provider](src/fetch.ts) validates the Markdown body, and the [transport](src/transport.ts) owns dispatch and cancellation.

See the [web subsystem](../../../docs/subsystems/web.md) for service types and [tool-web](../tool-web/README.md) for bounded model output.

</details>

-----

<a id="model-experience"></a>
## Model Experience

### Conversation tool results

#### What the model sees

The tools render sources or Markdown with an external-content notice. Search sends the query and, when enabled, the triggering question.

#### Token effect

No auxiliary model tokens are consumed. Conversation result tokens scale with returned summaries, snippets, or Markdown and are bounded by the consumer. API retrieval billing is independent of model tokens.

#### KV Cache effect

Tool results append after the existing conversation prefix. Provider registration adds no model context.

### Conversation tool list, indirectly

#### What the model sees

While these providers are selected, a conversation request for which one is not ready carries neither its tool's schema, `web_search` or `web_fetch`, nor that tool's prompt guidance; [`dsh-tool-web`](../tool-web/README.md#search-readiness) owns that effect.

#### Token effect

Withholding removes the tool's schema and its prompt guidance from the request.

#### KV Cache effect

A returning or removed web tool changes the declared tools as [`dsh-tool-web`](../tool-web/README.md#search-readiness) describes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The shared search request does not expose `localization`; the provider does not request full search content or consume `site_name`, `site_icon`, `rerank_score`, or `authority`. Returned summaries measured 1,000–2,300 characters on 2026-10-16, above the consumer's default cap.
- In 2026-10-16 probes, different `ori_question` values left result order, scores, and summaries unchanged; the provider still sends it because the guide documents it as an intent signal.
- API query and URL constraints are enforced by the remote service. An unresolvable Fetch target returned HTTP 500 rather than the documented 404 on 2026-10-16, and its failure carries the same endpoint guidance as an endpoint failure. Fetch exposes neither the target status nor the final redirect URL, so results report HTTP 200 and the requested URL; the provider discards the API's page title.
- `available()` cannot query asynchronous credential stores; `ready()` does, so model steps withhold the tools when the store lacks the key. A direct `ctx.web.search()` or `ctx.web.fetch()` call can still fail with a missing-credential error.
- Search pacing limits send times within one plugin instance. Other processes and clients share the service's 5 QPS limit without coordination, and network jitter can still bunch arrivals; an HTTP 429 fails that search, and `dsh-tool-web` then fails the whole multi-query call. Fetch is not paced, so parallel `web_fetch` calls can exceed the Fetch limit.

<a id="dev-note"></a>
### Dev Note

None.
