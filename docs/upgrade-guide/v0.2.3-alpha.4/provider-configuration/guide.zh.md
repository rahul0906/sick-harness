---
kind: upgrade-guide
description: "内置 profile 使用配置的模型 API 凭据，并移除 DeepSeek 账号和产品集成。"
---

# 升级后配置模型 API

[English](guide.md) | 中文

## 变更

内置 profile 使用模型 API 凭据。这些 profile 移除了 DeepSeek 账号路由、登录界面和上游产品数据报告。新会话使用初始 OpenAI 路由，也可以另选默认模型。已有会话保留记录中的模型选择。

删除 `web-deepseek-api.searchBilling` 和 `fetchBilling` 的覆盖配置。可选的 DeepSeek 网页提供方使用 API 密钥。内置 profile 不再包含 `/feedback` 和账号引导 RPC `models/initializeDefaultModel`。

## 迁移

1. 从 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 和通过 `--patch` 加载的覆盖文件中删除 `deepseek-account`、`llm-deepseek-account` 等已移除条目的覆盖配置。
2. 在**设置 → 模型**中配置提供商，或在当前 profile 的补丁中设置 `llm-pi-ai` 和 `agent-default-model`。如需访问 DeepSeek API，请选择目录中的 `deepseek` 并提供 API 密钥。详见[配置模型](../../../user/guide/providers.zh.md)。
3. 在开始新会话或继续使用旧路由的会话前，从输入框中选择已配置的模型。使用 SDK 时，请传入配置好的提供商和模型，替换 `deepseek-account`。
4. 发送一条简短消息，确认所选提供商返回响应。
