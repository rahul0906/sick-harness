---
kind: package-reference
description: "为一次请求解析配置的 DeepSeek API 密钥，并将其绑定到配置的部署。"
---

# @deepseek-ai/dsh-deepseek-auth

[English](README.md) | 中文

## 概述

为发往 DeepSeek 部署的请求解析 API 密钥。插件读取当前密钥引用，检查目的地址是否属于配置的来源，然后向调用方返回请求头。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [深入阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

将此可选插件与使用 API 密钥的 DeepSeek 模型或 Web 提供商一同挂载。未连接的部署使用 `https://api.deepseek.com` 和 `DEEPSEEK_API_KEY`。已连接的提供商提供自己的基础 URL 和密钥引用。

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

`authorize()` 返回目的地址和请求头。没有适用的密钥时返回 `undefined`。默认请求头为 `Authorization: Bearer`。Messages 和 Files 请求可指定 `apiKeyHeaders: ['x-api-key']`。密钥无效时报 `INVALID_CREDENTIAL`，无法解析目的地址时报 `UNRESOLVED_CONNECTION`。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

提供商在 `ctx.effect()` 中通过 `connect()` 注册当前连接。每次操作先读取当前部署设置并检查来源，再在解析候选凭据时读取当前密钥。调用方负责请求传输和失败报告。

</details>

-----

<a id="further-exploration"></a>
## 深入阅读

- [凭据引用](../../credentials/credentials/README.zh.md)
- [DeepSeek API 密钥认证](../../../docs/subsystems/account.zh.md)

<a id="model-experience"></a>
## 模型体验

无，因为该服务为 Host 插件提供请求认证头。

#### KV Cache 影响

不触发失效。API 密钥不进入请求前缀。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- **只注册一个部署**——请求使用其他部署时，请显式提供 API 密钥连接。
- **就绪状态表示已有密钥**——目的服务仍可能拒绝该密钥。

<a id="dev-note"></a>
### 开发备注

无。
