---
'@x0k/svelte-dnd': minor
---

**Breaking:** `@x0k/svelte-dnd/platforms/renderer` now exports composable platform builders instead of the all-in-one `createRendererPlatform`. Compose only the capabilities your plugins use:

```ts
import { resolveTarget } from '@x0k/svelte-dnd';
import {
  rendererAttributes,
  rendererClasses,
  rendererCore,
  rendererText,
  rendererTraversal,
  rendererTree,
} from '@x0k/svelte-dnd/platforms/renderer';

const platform = {
  ...rendererCore(renderer, { rectOf, isAttached, pointerGestureOf }),
  ...rendererAttributes(renderer),
  ...rendererText(renderer),
  ...rendererTraversal(renderer),
  ...rendererClasses(renderer),
  ...rendererTree(renderer),
  // plus any caller-supplied target-specific capabilities
};
```

`rendererCore(renderer, { rectOf, isAttached, pointerGestureOf?, onPointerDown? })` builds only the core port and conditional `pointerdown` bridge. Targeting is configured on `createDnd({ resolveTarget })`, and the renderer module does not import the generic targeting strategy. The derived builders are `rendererAttributes` (attribute read/write), `rendererText` (`textContentOf`), `rendererTraversal` (`contains`/`descendantsWithAttribute`), `rendererClasses` (`addClasses`) and `rendererTree` (`appendChild`/`removeElement`), so unused tree capabilities stay out of renderer bundles.
