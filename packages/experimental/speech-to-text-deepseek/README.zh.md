---
description: "使用 DeepSeek API Key 调用语音识别接口识别完整录音。"
kind: "package-reference"
---

# @deepseek-ai/dsh-speech-to-text-deepseek

[English](README.md) | 中文

## 概述

此 Provider 向 `speech-to-text` 注册 `deepseek-asr`，把每段完整录音发送到 DeepSeek 语音识别接口 `/v1/tools/asr`，并通过 `ctx.deepseekAuth` 解析 DeepSeek API Key。启用时不访问任何服务。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

[语音输入 Bundle](../voice-input-bundle/README.zh.md) 启用这一行。`ctx.deepseekAuth` 从已配置的 API Key 路由解析 endpoint 和密钥；没有该路由时，使用 `https://api.deepseek.com` 和 `DEEPSEEK_API_KEY`。`timeoutMs`（30,000 毫秒）限制包括响应正文在内的整次请求；`maxRequestBytes`（8 MiB）、`maxDurationSeconds`（120）和 `maxResponseBytes`（65,536）限制单次请求。

Provider 只使用绑定到 `/v1/tools/asr` 的 API Key：有配置路由时使用其 base URL 与密钥；否则使用 `https://api.deepseek.com` 和 `DEEPSEEK_API_KEY`。密钥已配置时处于就绪状态；否则报告不可用并提示配置 DeepSeek API Key。部署的 base URL 指向没有 `/v1/tools/asr` 的服务时，每次录音都以 `service-unavailable` 失败。

云端识别按音频时长向完成鉴权的凭据计费；Bundle 详情按界面语言链接 DeepSeek 的语音识别指南。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>维护者信息 — 点击展开</summary>

凭据记录或引用变化、调用 `prepare()` 时都会重新检查就绪状态；以最新一次检查为准，卸载后不再发布。API Key 路由配置无法解析时发布 `failed`，录音也在此停止并报告 `service-error`，与 `authorize()` 一致。没有需要下载或取消的资源。

录音先按规范 WAV 校验，确认时长不超过 `maxDurationSeconds`、大小不超过 `maxRequestBytes`，再原样作为唯一的 multipart 字段 `file` 发送。请求体按字节编码而不使用 `FormData`，因为上传被提前取消时，undici 的 `FormData` 写入流程会产生未处理的 rejection。服务自动判断语言，所以 Provider 只声明 `auto`。请求拒绝重定向。

服务没有幂等键且按时长计费，所以任何请求都不重试。HTTP 401 只按状态码分类，不依赖读取响应正文，映射为 `api-key-invalid`。400 与 413 映射为 `invalid-audio`，402 为 `quota-exceeded`，404 及没有收到响应的请求为 `service-unavailable`，408 与 504 为 `timeout`，429 与 503 为 `rate-limited`，其他状态码或格式错误的正文为 `service-error`。请求期间撤回 API Key 时，请求以 `service-error` 结束。失败时抛出 `SpeechTranscriptionError`，并以 `[speech-to-text-deepseek]` 前缀记录 endpoint 路径、状态码和服务返回的消息，从不记录音频或凭据。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

[语音输入子系统](../../../docs/subsystems/voice-input.zh.md)

-----

<a id="model-experience"></a>
## 模型体验

无，因为录音与转写不进入模型请求；之后的文字由普通用户提交拥有。

#### KV 缓存影响

没有直接影响；普通提交拥有消息内容。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 只支持对完整录音做一次性识别，不支持流式识别，也不能指定语言。录音不能超过 120 秒或 8 MiB。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者信息 — 点击展开</summary>

测试使用本机回环服务替身和已配置的 API Key 引用。没有测试访问生产接口。

</details>
