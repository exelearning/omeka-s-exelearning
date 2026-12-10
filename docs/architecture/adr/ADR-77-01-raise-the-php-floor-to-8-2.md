---
id: ADR-77-01
title: "Raise the module's PHP floor to 8.2"
status: Proposed
date: 2026-12-10
tracking_issue: 77
deciders:
  - "@erseco"
  - "opencode"
related:
  issues: []
  prs: [77]
  changes: []
  adrs:
    - ADR-39-01
supersedes: []
superseded_by: []
ai_assistance:
  tool: "OpenCode"
  model: "SubQ Savant 1.4 Free"
---

# ADR-77-01: Raise the module's PHP floor to 8.2

## Context

`composer.json` declared `"php": ">=7.4"` and pinned `config.platform.php` to
`7.4`. That promise was inherited from the era when Omeka S 4.0 and 4.1 still
supported PHP 7.4. It no longer reflects what the project can maintain: PHP 8.0
and 8.1 are end-of-life, and PHP 8.2 entered security-only support on
2025-12-31 and reaches end of life on 2026-12-31
(<https://www.php.net/supported-versions.php>, read 2026-12-10).

Keeping the 7.4 promise has a real cost. Production code still carried a
pre-8.1 workaround in `src/Controller/Admin/StylesController.php`, and CI kept a
dedicated PHP 7.4 job (`ci.yml` before this change) whose only purpose was to
prove a platform nobody should deploy. Dependencies also resolve against a
seven-year-old platform, hiding upgrades that current Omeka S installations
already run.

Other `ateeducacion` modules have already moved their Composer floor to
`^8.2` with `config.platform.php` set to `8.2`, for example
<https://github.com/ateeducacion/omeka-s-ModuleTemplate/pull/24> and
<https://github.com/ateeducacion/omeka-s-WebMCP/pull/27>. This module is part of
the same modernization campaign.

## Problem

Which PHP versions should the module declare, resolve dependencies for, and
test, now that PHP 7.4 is no longer a supported runtime?

## Decision drivers

- Source compatibility should match currently maintained language features
  (PHP 8.2 is already security-only; 8.3, 8.4, 8.5 and 8.6 are supported).
- Omeka S 4.x is the only supported core line (`config/module.ini` declares
  `^4.0.0`), and current Omeka S releases run on PHP 8.1 or newer.
- The module should not claim compatibility it does not test.
- CI cost: a matrix should cover the declared floor and a current maintained
  runtime, not every supported branch.
- Dependencies should resolve as they do on a real current server, without
  `--ignore-platform-reqs`.
- No behavior, route, schema, setting or release contract should change.

## Alternatives considered

### Option 1: Keep PHP `>=7.4`

Preserves the status quo, but keeps an untested, end-of-life platform in the
dependency solver and requires compatibility workarounds forever. Rejected:
PHP 7.4 reached end of life on 2022-11-28, and 8.0 and 8.1 are also unsupported
now.

### Option 2: Require PHP `^8.1`

Matches the minimum of Omeka S 4.2. Still loses the ability to use
`array_is_list()` and other 8.2-era language improvements, and 8.1 is already
end-of-life. Rejected as a half step.

### Option 3: Require PHP `^8.2`, test 8.2 and 8.4 (chosen)

8.2 is the agreed campaign floor and the last branch that still receives
security fixes today; 8.4 is a current maintained runtime supported by Omeka S
4.x. The floor stays testable while dependencies and syntax move forward.

### Option 4: Require PHP `^8.4`

Would drop 8.2 immediately, but Omeka S 4.x installations can still run on
older PHP 8.x, and the campaign's agreed floor is 8.2. Rejected for this
change; individual deployments should still prefer 8.4 or newer.

## Evidence

- <https://www.php.net/supported-versions.php>: as of 2026-12-10, 8.2 security
  support ends 2026-12-31; 8.3, 8.4, 8.5 and 8.6 are supported.
- Omeka S 4.2's own `composer.json` requires PHP `>=8.1`; this module declares
  `omeka_version_constraint = "^4.0.0"` in `config/module.ini`.
- `src/Controller/Admin/StylesController.php` carried a comment explaining that
  `isset($files[0])` was used because `array_is_list()` is PHP 8.1+. The
  function is available on the new floor.
- The PHPUnit suite passes unchanged on PHP 8.2 (`php:8.2-cli-alpine`) and on
  PHP 8.4, and CI now runs both.

## Decision

The module requires PHP `^8.2` in `composer.json` and resolves dependencies
with `config.platform.php` set to `8.2`. CI runs the suite on PHP 8.2 (the
floor, with coverage) and PHP 8.4 (a current maintained runtime). Omeka S stays
`^4.0.0`.

PHP 8.2 is a source-compatibility floor, not a deployment recommendation.
Production installations should use a supported PHP branch, preferably 8.4 or
newer where the corresponding Omeka S release supports it.

## Consequences

### Positive

- The declared platform matches what is actually tested.
- Composer resolves modern dependencies without platform overrides.
- Pre-8.1 compatibility workarounds can be removed.
- CI covers both the floor and a current runtime.

### Negative

- Installations still running PHP 7.4 or 8.1 can no longer use new module
  releases. They must upgrade PHP first.
- The 8.2 floor itself expires on 2026-12-31; another floor review will be
  needed soon.
- The CI matrix doubles the lint and test jobs.

### Neutral

- Omeka S compatibility is unchanged.
- Release packaging, routes, stored settings, media handling and editor
  integration are unaffected.

## Risks

- A dependency upgrade pulled in by the new platform could change runtime
  behavior. Mitigated by the full PHPUnit suite and the 90% coverage gate on
  both matrix entries.
- A developer may test only 8.4 and use syntax newer than 8.2. Mitigated by the
  blocking 8.2 matrix job and `config.platform.php`.
- PHP 8.6 deprecations (for example the `SplObjectStorage` aliases) may appear
  later. They are outside the declared floor but were addressed where the
  replacement is behavior-identical.

## Validation

- `make test` and `make test-coverage` on PHP 8.2 and 8.4 in CI; coverage is
  95.04% (1553/1634 lines) against the 90% gate.
- `composer validate --strict` and `composer audit` (no advisories).
- `make lint`, `make architecture-check`, `make check-untranslated` and
  `make compile-mo`.
- A Docker smoke test on Omeka S 4.2.1 / PHP 8.4.28 exercising the admin styles,
  media show and item show routes.

## Follow-up work

- Revisit the floor before PHP 8.2 reaches end of life on 2026-12-31.
- Mutation-driven test improvements are tracked separately in
  `feature/mutation-test-improvements`.

## References

- <https://www.php.net/supported-versions.php>
- <https://github.com/ateeducacion/omeka-s-ModuleTemplate/pull/24>
- <https://github.com/ateeducacion/omeka-s-WebMCP/pull/27>
- [ADR-39-01](ADR-39-01-render-media-through-the-media-renderer-manager.md):
  records the historical PHP 7.4 floor in its context; the renderer decision
  itself is unaffected.
- Pull request <https://github.com/exelearning/omeka-s-exelearning/pull/77>
