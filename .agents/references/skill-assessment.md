# Skill selection

Reviewed on 2026-09-12. The community `omeka-s` skill in
[szweibel/claude-skills](https://github.com/szweibel/claude-skills/tree/main/omeka-s)
was not installed: it assumes named Docker containers, recommends direct edits to compiled CSS
in one workflow, and includes broad SQL updates to resource visibility and site membership.
Those are unsuitable defaults for this repository. No official Omeka-maintained Agent Skills
collection was identified in this review. Use the [Omeka S developer documentation](https://omeka.org/s/docs/developer/)
and the supported core version for API contracts; local skills describe this project's behavior.

## Omeka S community skills

Reviewed on 2026-12-10. Nine skills from
[omeka-s-contrib/omeka-s-skills](https://github.com/omeka-s-contrib/omeka-s-skills) (tag
`v0.2.1`, MIT) were installed with
`gh skills install omeka-s-contrib/omeka-s-skills <skill>@v0.2.1 --dir .agents/skills`, so they keep
GitHub provenance and the weekly updater can refresh them. Each upstream skill keeps its own
`LICENSE.txt` verbatim.

| Skill | Why it applies here |
| --- | --- |
| `omeka-s-router` | A task often spans `Module.php`, `blueprint.json`, the Playground preview and the compose file. |
| `omeka-s-module-development` | The repository is an Omeka S module (`Module.php`, `config/module.ini`, `config/module.config.php`). |
| `omeka-s-testing` | Stubbed PHPUnit suite under `test/`, `make test`, CI matrix. |
| `omeka-s-mutation-testing` | Infection for PHP and StrykerJS for the module-owned JavaScript. |
| `omeka-s-security` | Uploaded executable content, ACL/CSRF boundaries, content proxy and `.phtml` escaping. |
| `omeka-s-blueprints` | `blueprint.json` drives both the Playground and the Docker demo. |
| `omeka-s-playground` | `.github/workflows/pr-playground-preview.yml` and share links. |
| `omeka-s-docker` | `docker-compose.yml` uses `erseco/alpine-omeka-s:4.2`. |
| `omeka-s-rest-api` | The module exposes `/api/exelearning` and consumes Omeka's API manager. |

Not installed: `omeka-s-theme-development` (no theme), `omeka-s-cli` and `omeka-s-cli-extension`
(no CLI commands) and `omeka-s-linked-data` (no vocabularies, resource templates or JSON-LD
exchange). Install them with the same command if that changes.

### Local skill name collisions

The repository already had local `omeka-s-module-development` and `omeka-s-testing` skills with
eXeLearning-specific knowledge. They were renamed to `exelearning-module-development` and
`exelearning-testing` (directory, frontmatter `name`, `.claude/skills/` symlink and internal
references) before the upstream skills were installed. Nothing was merged into the vendored copies:
upstream files stay verbatim and project procedures stay local.

### Compatibility

Project rules take precedence. The upstream skills describe current Omeka S releases on PHP 8.1+;
this module now targets `^8.3` (`composer.json`) with `config.platform.php` set to 8.3. CI verifies
the 8.3 floor and a current maintained runtime (8.4). See
[ADR-77-01](../../docs/architecture/adr/ADR-77-01-raise-the-php-floor-to-8-3.md).

`github-actions-hardening` was installed with `gh skills` from `github/awesome-copilot`.
It applies to the existing CI and the new skill updater. Keep the upstream copy unchanged;
the repository's version-tag policy overrides its SHA-pinning recommendation.
License: `../licenses/github-awesome-copilot-MIT.txt`.

The guidance separates always-needed repository constraints from task-triggered procedures,
following [OpenAI's skills and prompts guidance](https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra),
[Anthropic's prompting guidance](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5),
[context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents),
and [Agent Skills](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills).

The existing `security-audit` skill was reinstalled from `cloudflare/security-audit-skill`
with `gh skills` so provenance and automated updates work. It is reserved for requested
vulnerability investigations; routine edits do not require a full audit. Its MIT license is
retained in `../licenses/cloudflare-security-audit-MIT.txt`.
