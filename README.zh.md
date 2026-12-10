# Sick Harness

[English](README.md) | 中文

Sick Harness（`dsh`）是派生自 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的智能体框架，支持配置模型提供商。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

## 开发者预览

Sick Harness 处于开发者预览阶段。配置和 API 可能随版本变化。

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

<a id="run-from-source"></a>

### 从源码运行

在此派生仓库的检出目录中安装依赖、构建并启动 Web UI。

```sh
pnpm install
pnpm run build
pnpm dsh web
```

打开**设置 → 模型**配置提供商，然后在输入框中选择模型。[模型指南](docs/user/guide/providers.zh.md)介绍内置提供商目录和自定义端点。

### 运行无界面任务

在环境中设置 `OPENAI_API_KEY` 后，可使用初始配置在当前目录中运行任务。

```sh
pnpm dsh --profile headless "Summarize this repository"
```

要使用其他提供商，请在当前 profile 的 `cordis.patch.yml` 中配置 `llm-pi-ai` 和 `agent-default-model` 条目。详见 [CLI 指南](apps/cli/README.zh.md)和[提供商参考](packages/llm/llm-pi-ai/README.zh.md)。

## 参与贡献

参见 [CONTRIBUTING.md](CONTRIBUTING.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`pnpm run dev:web` 会在一个终端里完成构建、启动，并在源码修改时重建 client bundle；`make help` 列出 Web 与 Desktop 对应的 Make target。完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
