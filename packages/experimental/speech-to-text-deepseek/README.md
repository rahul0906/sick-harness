---
description: "Recognize complete recordings with the DeepSeek speech recognition API using a DeepSeek API key."
kind: "package-reference"
---

# @deepseek-ai/dsh-speech-to-text-deepseek

English | [中文](README.zh.md)

## Summary

This provider registers `deepseek-asr` with `speech-to-text` and sends each complete recording to the DeepSeek speech recognition API, `/v1/tools/asr`, using a DeepSeek API key resolved by `ctx.deepseekAuth`. Activation contacts no service.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The [voice input bundle](../voice-input-bundle/README.md) enables this row. `ctx.deepseekAuth` resolves the API-key route endpoint and key, or uses `DEEPSEEK_API_KEY` at `https://api.deepseek.com` when that route is absent. `timeoutMs` (30,000 ms) bounds the request including its response body; `maxRequestBytes` (8 MiB), `maxDurationSeconds` (120) and `maxResponseBytes` (65,536) bound one request.

The provider uses only the API key bound to `/v1/tools/asr` at the configured route's origin. It is ready when that key is configured; otherwise it reports unavailable with guidance to configure a DeepSeek API key. A deployment whose base URL points at a service without `/v1/tools/asr` fails each recording as `service-unavailable`.

Cloud recognition is billed by audio duration to the credential that authenticated the request; the bundle details link DeepSeek's speech recognition guide in the UI language.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Maintainer details — click to expand</summary>

Readiness is re-inspected when a credential record or reference changes and on `prepare()`; the latest inspection wins and disposal stops publication. API-key route settings that do not resolve publish `failed`, and a recording stops there as `service-error`, as `authorize()` does. There is nothing to download or cancel.

A recording is checked as canonical WAV no longer than `maxDurationSeconds` and no larger than `maxRequestBytes`, then sent unchanged as the single multipart field `file`. The body is encoded as bytes, not `FormData`, because undici's `FormData` pump rejects unhandled when an upload is cancelled early. The service detects the language itself, so the provider lists only `auto`. Requests refuse redirects.

The service has no idempotency key and bills by duration, so no request is retried. HTTP 401 is classified from the status before any body read as `api-key-invalid`. 400 and 413 map to `invalid-audio`, 402 to `quota-exceeded`, 404 and a request that received no response to `service-unavailable`, 408 and 504 to `timeout`, 429 and 503 to `rate-limited`, and other statuses or malformed bodies to `service-error`. A withdrawn API key ends an in-flight request as `service-error`. Failures throw `SpeechTranscriptionError` and log the endpoint path, status and the service's message with the `[speech-to-text-deepseek]` prefix, never audio or credentials.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

[Voice input subsystem](../../../docs/subsystems/voice-input.md)

-----

<a id="model-experience"></a>
## Model Experience

None, as recordings and transcription remain outside model requests; ordinary user submission owns any later text.

#### KV Cache effect

No direct effect; ordinary submission owns the message content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Only one-shot transcription of a complete recording is supported; there is no streaming recognition and no language hint. Recordings must not exceed 120 seconds or 8 MiB.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer details — click to expand</summary>

Tests run against loopback service doubles with a configured API-key reference. No test calls the production API.

</details>
