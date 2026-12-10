# Sick Harness

English | [中文](README.zh.md)

Sick Harness (`dsh`) is a provider-configurable agent harness forked from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

## Developer preview

Sick Harness is in developer preview. Configuration and APIs may change between releases.

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from source

From a checkout of this fork, install dependencies, build, and start the Web UI.

```sh
pnpm install
pnpm run build
pnpm dsh web
```

Open **Settings → Models** to configure your provider and select a model in the composer. The [model guide](docs/user/guide/providers.md) covers the provider catalog and custom endpoints.

### Run a headless task

With `OPENAI_API_KEY` in your environment, the starter configuration can run a task from the current directory.

```sh
pnpm dsh --profile headless "Summarize this repository"
```

To use a different provider, configure the `llm-pi-ai` and `agent-default-model` entries in the active profile's `cordis.patch.yml`. See the [CLI guide](apps/cli/README.md) and [provider reference](packages/llm/llm-pi-ai/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
