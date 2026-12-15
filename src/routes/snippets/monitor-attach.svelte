<script lang="ts">
  import { subscribe } from '#lib/index.js';
</script>

<!-- Attachment form: subscribes on mount, unsubscribes on unmount -->
<div
  {@attach () =>
    subscribe(dnd, 'move', ({ op }) => {
      highlight(op);
    })}
>
  …
</div>
