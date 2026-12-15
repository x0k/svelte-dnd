<script lang="ts">
  import CodeBlock from '../components/CodeBlock.svelte';

  import contextExampleHtml from '../snippets/context-example.ts?shiki';
  import entitiesExampleHtml from '../snippets/entities-example.ts?shiki';
</script>

<h1 class="mb-3 text-3xl font-bold">API reference</h1>
<p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
  Entry points, the context and entity functions, hooks and monitors.
</p>
<section id="entry-points" class="scroll-mt-24">
  <h2 class="mt-16 mb-5 text-2xl font-bold">Entry points</h2>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    The barrel (<code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >@x0k/svelte-dnd</code
    >) is core-only. Everything else is a subpath, so custom-resolver contexts
    never bundle default targeting code, for example.
  </p>
  <div class="mb-4 overflow-x-auto">
    <table class="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th
            class="border border-neutral-200 bg-neutral-50 px-3 py-2 text-left font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            >Subpath</th
          >
          <th
            class="border border-neutral-200 bg-neutral-50 px-3 py-2 text-left font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            >Contents</th
          >
        </tr>
      </thead>
      <tbody>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/targeting</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">resolveTarget</code>
            (default strategy),
            <code class="font-mono text-[0.92em]">collisions(dnd, op)</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/collision</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">rectContains</code>,
            <code class="font-mono text-[0.92em]">rectIntersection</code>,
            <code class="font-mono text-[0.92em]">closestCenter</code>, geometry
            helpers
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">@x0k/svelte-dnd/list</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Immutable
            <code class="font-mono text-[0.92em]">moveItem</code>,
            <code class="font-mono text-[0.92em]">insertItem</code>,
            <code class="font-mono text-[0.92em]">removeItem</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/modifiers</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]"
              >restrictToAxis('x' | 'y')</code
            >,
            <code class="font-mono text-[0.92em]">snapToGrid(size)</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/sortable</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">createSortableList</code>,
            <code class="font-mono text-[0.92em]">createSortableLists</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/plugins/pointer-sensor</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">pointerSensor</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/plugins/keyboard-sensor</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">keyboardSensor</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/plugins/ghost</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">ghost</code> (drag clone)
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/plugins/autoscroll</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">autoscroll</code>
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >@x0k/svelte-dnd/internals</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Symbol keys for advanced plugins (prefer the public API)
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</section>
<section id="api" class="scroll-mt-24">
  <h2 class="mt-16 mb-5 text-2xl font-bold">API</h2>

  <h3 id="api-context" class="mt-10 mb-3 text-lg font-semibold">Context</h3>
  <CodeBlock html={contextExampleHtml} />
  <div class="mb-4 overflow-x-auto">
    <table class="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th
            class="border border-neutral-200 bg-neutral-50 px-3 py-2 text-left font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            >Function</th
          >
          <th
            class="border border-neutral-200 bg-neutral-50 px-3 py-2 text-left font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            >Description</th
          >
        </tr>
      </thead>
      <tbody>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">createDnd(options)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Create a context. Options:
            <code class="font-mono text-[0.92em]">resolveTarget</code>
            (required),
            <code class="font-mono text-[0.92em]">plugins</code>,
            <code class="font-mono text-[0.92em]">modifiers</code>.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">status(dnd)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            <code class="font-mono text-[0.92em]">'idle' | 'dragging'</code>
            (reactive).
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">operations(dnd)</code>
            /
            <code class="font-mono text-[0.92em]">operation(dnd)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            All active operations / the first one.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">draggables(dnd)</code>
            /
            <code class="font-mono text-[0.92em]">droppables(dnd)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Reactive registry views (<code class="font-mono text-[0.92em]"
              >ReadonlyMap</code
            >).
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >subscribe(dnd, type, handler)</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Monitor events:
            <code class="font-mono text-[0.92em]">beforeStart</code>,
            <code class="font-mono text-[0.92em]">start</code>,
            <code class="font-mono text-[0.92em]">move</code>,
            <code class="font-mono text-[0.92em]">over</code>,
            <code class="font-mono text-[0.92em]">beforeDrop</code>,
            <code class="font-mono text-[0.92em]">drop</code>,
            <code class="font-mono text-[0.92em]">cancel</code>,
            <code class="font-mono text-[0.92em]">finish</code>.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >subscribeRegistry(dnd, listener)</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Attach/detach and draggable-handle changes (what sensors use).
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">startDrag</code> /
            <code class="font-mono text-[0.92em]">moveDrag</code> /
            <code class="font-mono text-[0.92em]">stopDrag</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Drive drags programmatically or from a custom sensor.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">inspectDnd(dnd)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Plain-data snapshot (status, operations, entity ids) for
            logging/tests.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">ownerOf(entity | op)</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            The owning <code class="font-mono text-[0.92em]">Dnd</code>.
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Event payloads carry the
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >DragOperation</code
    >; resolve geometry and entities with
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >sourceOf(op)</code
    >
    /
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >targetOf(op)</code
    >,
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >positionOf(op)</code
    >
    (snapshot),
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >currentPointOf(op)</code
    >
    (live, zero-allocation, for hot paths),
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >deltaOf(op)</code
    >,
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >shapeOf(op)</code
    >
    and
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >targetIdOf(op)</code
    >. Refresh a stale activation shape mid-drag with
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >updateShape(op, shape)</code
    >.
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >beforeStart.preventDefault()</code
    >
    vetoes a drag start;
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >beforeDrop.preventDefault()</code
    >
    downgrades a drop to a cancel.
  </p>

  <h3 id="api-entities" class="mt-10 mb-3 text-lg font-semibold">Entities</h3>
  <CodeBlock html={entitiesExampleHtml} />
  <div class="mb-4 overflow-x-auto">
    <table class="w-full border-collapse text-sm">
      <thead>
        <tr>
          <th
            class="border border-neutral-200 bg-neutral-50 px-3 py-2 text-left font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            >Function</th
          >
          <th
            class="border border-neutral-200 bg-neutral-50 px-3 py-2 text-left font-semibold text-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
            >Description</th
          >
        </tr>
      </thead>
      <tbody>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >createDraggable(dnd, options)</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Options:
            <code class="font-mono text-[0.92em]">id</code>,
            <code class="font-mono text-[0.92em]">data?</code>,
            <code class="font-mono text-[0.92em]">disabled?</code>,
            <code class="font-mono text-[0.92em]">modifiers?</code>, hooks
            below.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >createDroppable(dnd, options)</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Options:
            <code class="font-mono text-[0.92em]">id</code>,
            <code class="font-mono text-[0.92em]">accepts?</code>,
            <code class="font-mono text-[0.92em]">detect?</code>,
            <code class="font-mono text-[0.92em]">priority?</code>,
            <code class="font-mono text-[0.92em]">disabled?</code>, hooks below.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">drag(entity)</code> /
            <code class="font-mono text-[0.92em]">drop(entity)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Attachments binding an element to a role.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">dragHandle(entity)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Attachment binding a handle element (several allowed; may live
            outside the draggable's subtree).
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">elementOf</code> /
            <code class="font-mono text-[0.92em]">handleOf</code> /
            <code class="font-mono text-[0.92em]">handlesOf</code> /
            <code class="font-mono text-[0.92em]">payloadOf</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Entity reads. <code class="font-mono text-[0.92em]">data</code>
            and drop payloads are live
            <code class="font-mono text-[0.92em]">DeepReadonly&lt;T&gt;</code>
            views.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">isDragged(e)</code> /
            <code class="font-mono text-[0.92em]">isOver(e)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Reactive predicates for templates.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]">isDisabled(e)</code></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Disabled state, read lazily from options.
          </td>
        </tr>
        <tr>
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
            ><code class="font-mono text-[0.92em]"
              >accepts(droppable, draggable)</code
            ></td
          >
          <td
            class="border border-neutral-200 px-3 py-2 align-top dark:border-neutral-800"
          >
            Targeting eligibility right now (connected, enabled,
            <code class="font-mono text-[0.92em]">accepts</code>
            passes) — not the hit test.
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Hooks receive one context object:
  </p>
  <ul
    class="mb-5 list-disc space-y-2 pl-6 leading-7 text-neutral-800 dark:text-neutral-200"
  >
    <li>
      <strong>Draggable:</strong>
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onStart(&#123; draggable, op &#125;)</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove(&#123; draggable, op, event &#125;)</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onBeforeDrop(&#123; data, draggable, op &#125;)</code
      >
    </li>
    <li>
      <strong>Droppable:</strong>
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onEnter / onLeave(&#123; droppable, draggable, op &#125;)</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove(&#123; droppable, draggable, op, event &#125;)</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onDrop(&#123; data, droppable, draggable, op &#125;)</code
      >
    </li>
  </ul>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >draggable</code
    >
    is always the dragged source;
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >data</code
    >
    is
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >undefined</code
    > when the source provides no payload.
  </p>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    <strong>Hooks vs monitor.</strong> Hooks are per-entity behavior — they fire
    only for their entity and need no subscription management. The monitor (<code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >subscribe</code
    >) is for global observation (plugins, logging, cleanup on
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >finish</code
    >) and the two global vetoes above.
  </p>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Within a move the order is monitor
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >move</code
    >
    → target
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onLeave</code
    >
    /
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onEnter</code
    >
    /
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onMove</code
    >
    → source
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onMove</code
    >
    (inside
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onEnter</code
    >, the operation's target is already the new droppable; inside
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onLeave</code
    >
    it is still the one being left).
  </p>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Within a stop: target
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onLeave</code
    >
    → monitor
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >beforeDrop</code
    >
    → source
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onBeforeDrop</code
    >
    → monitor
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >drop</code
    >
    → target
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >onDrop</code
    >
    → monitor
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >finish</code
    >.
  </p>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >finish</code
    >
    is guaranteed even if a hook throws — the error then propagates to the caller/sensor,
    and the
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >finish</code
    >
    reason reflects the actual outcome (<code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >'drop'</code
    >
    only once drop delivery has begun). Reentrant
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >stopDrag</code
    >
    /
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >moveDrag</code
    >
    for an operation that is already stopping are ignored.
  </p>
</section>
