---
description: "Optional DeepSeek API-key authentication for model and web requests."
kind: "package-group"
---

# account/ — DeepSeek API key authentication

English | [中文](README.zh.md)

## Summary

The optional authentication plugin resolves API key references for DeepSeek model and web services. It checks the request destination before returning headers.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

Mount the request authentication plugin alongside the DeepSeek API-key provider or the optional DeepSeek web providers.

| Package | Role | ctx key |
|---|---|---|
| [`deepseek-auth/`](deepseek-auth/README.md) | Resolves API keys for individual DeepSeek requests | `ctx.deepseekAuth` |

-----

<a id="related-documentation"></a>
## Related documentation

The subsystem reference covers request authentication. The credential store owns API key references and values.

- [API key authentication](../../docs/subsystems/account.md)
- [Credentials subsystem reference](../../docs/subsystems/credentials.md) — the credential records the grant is stored in.
- [Capability seams](../../docs/capability-seams.md) — the Service Definition / Service Provider / Consumer split this family follows.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
