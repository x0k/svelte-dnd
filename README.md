# @x0k/svelte-dnd

A small, headless drag-and-drop engine for Svelte 5. No classes, no
public state: every record is opaque, and its internals are reachable
only through free functions. Behavior is composed from tree-shakeable
plugins and subpath entry points, so you bundle only the sensor,
collision and targeting code you use.

- **Documentation & live demos:**
  <https://x0k.github.io/svelte-dnd/>

The documentation (quick start, core concepts, full API reference,
plugins, the sortable preset, collision/targeting, and consumer
patterns) lives on the demo page itself, with live demos embedded in
the relevant sections, and ships with the GitHub Pages deployment.

## Installation

```sh
pnpm add @x0k/svelte-dnd
# or: npm install @x0k/svelte-dnd
```

Requires Svelte 5 (`^5.0.0` peer dependency):

```svelte
<script lang="ts">
  import { createDnd, drag, drop, isDragged } from '@x0k/svelte-dnd';
  import { pointerSensor } from '@x0k/svelte-dnd/plugins/pointer-sensor';
  import { ghost } from '@x0k/svelte-dnd/plugins/ghost';
  import { createSortableList } from '@x0k/svelte-dnd/plugins/sortable';
  import { resolveTarget } from '@x0k/svelte-dnd/targeting';

  interface Item {
    id: string;
    label: string;
  }

  let portalEl: HTMLDivElement | undefined;

  const dnd = createDnd<Item>({
    resolveTarget,
    plugins: [pointerSensor(), ghost({ portalTo: () => portalEl })],
  });

  let items = $state<Item[]>([
    { id: '1', label: 'Foo' },
    { id: '2', label: 'Bar' },
  ]);

  const sortable = createSortableList(dnd, {
    items: () => items,
    onItemsChange: (next) => {
      items = next;
    },
  });
</script>

<div bind:this={portalEl}>
  {#each items as item (item.id)}
    {const entities = $derived(sortable.item(item))}
    <div
      class:dragged={isDragged(entities.draggable)}
      {@attach drag(entities.draggable)}
      {@attach drop(entities.droppable)}
    >
      {item.label}
    </div>
  {/each}
</div>
```

Drag to reorder. See the
[documentation](https://x0k.github.io/svelte-dnd/#demos) for the
core primitives, plugins, and full API reference.

## Development

`nix develop` optionally provides Node, pnpm and version-matched
Playwright browsers; otherwise any Node ≥ 20.19 with pnpm works.

```sh
pnpm install
pnpm dev            # demo app + documentation
pnpm check          # svelte-check
pnpm lint           # format check + eslint
pnpm test:unit -- --run
pnpm test:e2e       # browser drag tests against the demo
pnpm build          # demo + docs (adapter-static -> build/)
pnpm build:package  # library (dist/, svelte-package + publint)
```

### CI, demo deployment, releases

- **CI** (`.github/workflows/ci.yml`) runs on pushes and pull
  requests to `main`: lint, type-check, unit (browser) tests and the
  package build in one job, Playwright e2e tests in another.
- **Demo + docs** (`.github/workflows/pages.yml`) deploy `build/` to
  GitHub Pages on every push to `main`, built with
  `BASE_PATH=/svelte-dnd` so assets resolve under the project path.
  One-time repo setup: Settings → Pages → Source: **GitHub Actions**.
- **Releases** use [Changesets](https://github.com/changesets/changesets)
  with the GitHub changelog. For a user-facing change, run
  `pnpm changeset`, pick a `patch` / `minor` / `major` bump, and
  commit the generated file with your PR (docs-only and internal
  changes can skip it). Merging to `main` opens a _Version Packages_
  PR that bumps the version and writes `CHANGELOG.md`; merging that
  PR publishes `@x0k/svelte-dnd` to npm via
  `.github/workflows/release.yml`. The first release publishes the
  version in `package.json` as-is (`0.0.1`).
- **Publishing uses npm trusted publishing** (OIDC from GitHub
  Actions) — there is no `NPM_TOKEN` secret. A trusted publisher can
  only be configured for a package that already exists on npm, so a
  new package is bootstrapped once:
  `pnpm release:bootstrap @x0k/svelte-dnd` stages a throwaway
  `0.0.0-bootstrap` draft (which creates the package name) and
  configures the GitHub Actions trusted publisher for `release.yml`.
  Land the first real release (`0.0.1`) through the Release workflow
  within two days (the trusted publisher expires otherwise), then run
  `pnpm release:cleanup @x0k/svelte-dnd` to remove the staged draft.
  See `scripts/release/README.md`.

## License

MIT — see [LICENSE](./LICENSE).
