---
kind: package-reference
description: "Resolve a configured DeepSeek API key for one request and bind it to the configured deployment."
---

# @deepseek-ai/dsh-deepseek-auth

English | [中文](README.zh.md)

## Summary

Resolve the API key for a request to a DeepSeek deployment. The plugin reads the current key reference and verifies that the destination belongs to the configured origin before returning request headers to the caller.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount this optional plugin alongside a DeepSeek API-key model or web provider. An unconnected deployment uses `DEEPSEEK_API_KEY` at `https://api.deepseek.com`. A connected provider supplies its own base URL and key reference.

```ts
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-deepseek-auth'

declare const ctx: Context
declare const signal: AbortSignal

const authorization = await ctx.deepseekAuth.authorize({
  consumer: 'my-plugin',
  accepts: ['api-key'],
  destination: { path: '/v1/models' },
}, signal)
if (authorization === undefined) throw new Error('Configure DEEPSEEK_API_KEY')
```

`authorize()` returns the destination and headers or `undefined` if no API key applies. The default header is `Authorization: Bearer`. Specify `apiKeyHeaders: ['x-api-key']` for Messages and Files. Invalid keys fail with `INVALID_CREDENTIAL`; unresolved destinations fail with `UNRESOLVED_CONNECTION`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

A provider registers its current connection through `connect()` inside `ctx.effect()`. Each operation reads the active deployment settings before checking the origin and reads the current key when it resolves the candidate. The caller owns request transport and failure reporting.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Credential references](../../credentials/credentials/README.md)
- [DeepSeek API key authentication](../../../docs/subsystems/account.md)

<a id="model-experience"></a>
## Model Experience

None, as the service provides request authentication headers to Host plugins.

#### KV Cache effect

No invalidation. API keys do not enter the request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **One registered deployment** — pass an explicit API-key connection in a request that uses a separate deployment.
- **Readiness reports presence** — a destination can still reject a configured key.

<a id="dev-note"></a>
### Dev Note

None.
