---
id: ADR-77-01
title: "Raise the module's PHP floor to 8.3"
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

# ADR-77-01: Raise the module's PHP floor to 8.3

## Context

`composer.json` declared `"php": ">=7.4"` and pinned `config.platform.php` to
`7.4`. That promise was inherited from the era when Omeka S 4.0 and 4.1 still
supported PHP 7.4. It no longer reflects what the project can maintain. PHP 7.4
reached end of life on 2022-11-28; PHP 8.0 and 8.1 are also unsupported. PHP 8.2
finished active support on 2024-12-31 and reaches end of life on 2026-12-31,
while 8.3 is supported for security fixes until 2027-12-31 and 8.4 until
2028-12-31 (<https://www.php.net/supported-versions.php>, read 2026-12-10).

The PHP 7.4 floor was tested: `.github/workflows/ci.yml` had a dedicated PHP 7.4
job. It is dropped deliberately because no supported Omeka S deployment should
run it, not because it was never verified.

Keeping the 7.4 promise has a real cost. Production code carried a comment
explaining that `isset($files[0])` was used instead of `array_is_list()`, which
was introduced in PHP 8.1 and therefore unavailable on a 7.4 floor. Dependencies
also resolved against a platform that current servers no longer run, hiding
upgrades that current Omeka S installations already have.

The `ateeducacion` modernization campaign initially standardised on `^8.2`.
During the review of pull request 77, the maintainer asked for `^8.3` because
PHP 8.2 is about to reach end of life. This ADR records that decision for this
module; it does not silently change the floor of the other campaign modules.

## Problem

Which PHP versions should the module declare, resolve dependencies for, and
test, now that PHP 7.4, 8.0, 8.1 and soon 8.2 are unsupported?

## Decision drivers

- Source compatibility should match a PHP branch that still receives security
  fixes for a reasonable period.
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

Preserves the status quo, but keeps an end-of-life platform in the dependency
solver and requires compatibility workarounds forever. Rejected.

### Option 2: Require PHP `^8.1`

Matches the minimum of Omeka S 4.2. PHP 8.1 is already end of life and cannot
use newer language features. Rejected.

### Option 3: Require PHP `^8.2`

The campaign's original floor. PHP 8.2 reaches end of life on 2026-12-31, weeks
after this decision. Rejected after maintainer review.

### Option 4: Require PHP `^8.3`, test 8.3 and 8.4 (chosen)

8.3 has security support until 2027-12-31 and is the oldest branch that gives
the module a full year of support. 8.4 is the recommended current runtime
supported by Omeka S 4.x. The floor stays testable while dependencies and
syntax move forward.

### Option 5: Require PHP `^8.4`

Would drop installations still running 8.3 and increase the floor beyond what
the review asked. Rejected for this change; individual deployments should still
prefer 8.4 or newer.

## Evidence

- <https://www.php.net/supported-versions.php>: as of 2026-12-10, 8.2 security
  support ends 2026-12-31, 8.3 on 2027-12-31, 8.4 on 2028-12-31, 8.5 on
  2029-12-31 and 8.6 on 2030-12-31.
- Omeka S 4.2's own `composer.json` requires PHP `>=8.1`; this module declares
  `omeka_version_constraint = "^4.0.0"` in `config/module.ini`.
- `src/Controller/Admin/StylesController.php` carried a comment explaining that
  `array_is_list()` (PHP 8.1+) was avoided on the 7.4 floor.
- Omeka S `ModuleManagerFactory` checks only `omeka_version_constraint`
  (verified in v4.0.4, v4.1.1 and v4.2.1); a module's Composer PHP constraint is
  not enforced when installing from a ZIP. The README therefore tells
  administrators to upgrade PHP first.
- The PHPUnit suite passes on PHP 8.3 and 8.4, and CI runs both.

## Decision

The module requires PHP `^8.3` in `composer.json` and resolves dependencies
with `config.platform.php` set to `8.3`. CI runs the suite on PHP 8.3 (the
floor, with coverage) and PHP 8.4 (the recommended runtime). Omeka S stays
`^4.0.0`.

PHP 8.3 is a source-compatibility floor, not a deployment recommendation.
Production installations should use a supported PHP branch, preferably 8.4 or
newer where the corresponding Omeka S release supports it.

## Consequences

### Positive

- The declared platform matches what is actually tested.
- Composer resolves modern dependencies without platform overrides.
- The pre-8.1 compatibility guard can use the native function.
- CI covers both the floor and a current runtime.

### Negative

- Installations still running PHP 7.4, 8.0, 8.1 or 8.2 can no longer use new
  module releases. They must upgrade PHP first.
- The floor must be reviewed again before 2027-12-31.
- The CI matrix doubles the lint and test jobs.

### Neutral

- Omeka S compatibility is unchanged.
- Release packaging, routes, stored settings, media handling and editor
  integration are unaffected.

## Risks

- A dependency upgrade pulled in by the new platform could change runtime
  behavior. Mitigated by the full PHPUnit suite and the 90% coverage gate on
  the floor.
- A developer may test only 8.4 and use syntax newer than 8.3. Mitigated by the
  blocking 8.3 matrix job and `config.platform.php`.
- PHP 8.5 deprecations (for example the `SplObjectStorage` aliases) may appear
  later. They are outside the declared floor but were addressed where the
  replacement is behavior-identical.
- Omeka S does not enforce the PHP requirement on ZIP installs. Documented in
  the README; there is no safe module-level guard that would not risk breaking
  the whole installation.

## Validation

- `make test` and `make test-coverage` on PHP 8.3 (coverage) and PHP 8.4 in CI;
  coverage is 95.04% (1553/1634 lines) against the 90% gate.
- `composer validate --strict` and `composer audit` (no advisories).
- `make lint`, `make architecture-check`, `make check-untranslated` and
  `make compile-mo`.
- A Docker smoke test on Omeka S 4.2.1 / PHP 8.4.28 exercising the admin
  styles, media show and item show routes.

## Follow-up work

- Revisit the floor before PHP 8.3 reaches end of life on 2027-12-31.
- Decide whether the other campaign modules should also move from 8.2 to 8.3.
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
