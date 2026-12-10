---
kind: upgrade-guide
description: "The built-in profiles use configured model API credentials and remove the DeepSeek account and product integrations."
---

# Configure a model API after upgrading

English | [中文](guide.zh.md)

## Change

The built-in profiles use model API credentials. The DeepSeek account route, login UI, and upstream product reporting are removed from these profiles. New sessions use the starter OpenAI route unless you select a different default. Existing sessions keep their recorded model selection.

Remove overrides for `web-deepseek-api.searchBilling` and `fetchBilling`. Optional DeepSeek web providers use API keys. The built-in profiles omit `/feedback` and the account onboarding RPC `models/initializeDefaultModel`.

## Migration

1. Remove overrides for retired rows such as `deepseek-account` and `llm-deepseek-account` from `$DSH_HOME/profiles/<profile>/cordis.patch.yml` and any overlays passed with `--patch`.
2. Configure a provider in **Settings → Models**, or set `llm-pi-ai` and `agent-default-model` in the active profile patch. For DeepSeek API access, select the `deepseek` catalog provider and supply an API key. See [Configure models](../../../user/guide/providers.md).
3. Select the configured model in the composer before starting a new session or continuing a session that used the retired route. When using an SDK, pass the configured provider and model instead of `deepseek-account`.
4. Send a short message and confirm the selected provider returns a response.
