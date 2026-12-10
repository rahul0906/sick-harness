---
description: "为 DeepSeek 模型和 Web 请求提供可选的 API 密钥认证。"
kind: "package-group"
---

# account/ — DeepSeek API 密钥认证

[English](README.md) | 中文

## 概述

可选的认证插件为 DeepSeek 模型和 Web 服务解析 API 密钥引用，并在返回请求头前检查目的地址。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

将请求认证插件与 DeepSeek API 密钥提供商或可选的 DeepSeek Web 提供商一起挂载。

| 包 | 角色 | ctx 键 |
|---|---|---|
| [`deepseek-auth/`](deepseek-auth/README.zh.md) | 为单次 DeepSeek 请求解析 API 密钥 | `ctx.deepseekAuth` |

-----

<a id="related-documentation"></a>
## 相关文档

子系统参考说明请求认证。凭据存储管理 API 密钥引用和值。

- [API 密钥认证](../../docs/subsystems/account.zh.md)
- [凭据子系统参考](../../docs/subsystems/credentials.zh.md)——保存授权的凭据记录。
- [能力 seam](../../docs/capability-seams.zh.md)——本家族遵循的 Service Definition / Service Provider / Consumer 拆分。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
