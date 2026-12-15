<!-- Attachment form: subscribes on mount, unsubscribes on unmount -->
<div
  {@attach () =>
    subscribe(dnd, 'move', ({ op }) => {
      highlight(op);
    })}
>
  …
</div>
