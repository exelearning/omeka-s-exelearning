# Browser test double

`dom.cjs` is a deliberately small browser double for the module-owned scripts
under `asset/js/`. It is not a DOM implementation. Its contract tests live in
`test/dom-harness.test.cjs`.

## Supported

- An element tree with `appendChild`/`removeChild`, attributes, `dataset`,
  `classList`, `textContent`, a small `innerHTML` parser and `style`.
- Simple selectors: tag, `#id`, `.class`, `[attr]`, `[attr="value"]`,
  `[attr*="value"]`, `:not(...)`, and comma-separated lists.
- Event capture, target and bubble phases, `preventDefault`,
  `stopPropagation` and `stopImmediatePropagation`.
- `MutationObserver` with `childList` and `subtree` semantics.
- Fake `setTimeout`/`setInterval` with deterministic ordering through `tick()`.
- A `Window` double that records `postMessage` calls with their target origin.

## Known limitations

- `window` is not `globalThis`. Scripts that use bare globals instead of
  `window.*` would not see the same object a browser provides. The module
  scripts always go through `window`.
- An iframe's `contentWindow` is a separate double without its own `document`.
  Parent/iframe document isolation is therefore not modelled; tests only use the
  iframe window as a message source.
- Disabled form controls still dispatch click events. The module scripts check
  the `--disabled` class themselves, so the harness does not emulate the
  browser's suppression.
- No layout, CSS, navigation, history, storage, `requestAnimationFrame`,
  `IntersectionObserver` or real network. `fetch`, `Blob`, `File` and
  `URL.createObjectURL` are injected by each test.
- `tick()` is synchronous: it runs timer callbacks but not promise microtasks.
  Tests must `await` to let `.then()` callbacks run.
- Only the selectors and attributes the module scripts actually use are
  implemented.

## StrykerJS

Scripts run inside `node:vm`. StrykerJS activates a mutant through
`__STRYKER_ACTIVE_MUTANT__`, which the instrumented code reads from
`globalThis.process.env`. The sandbox exposes `process: { env: process.env }`
for that reason. Removing it makes every mutant silently survive.
