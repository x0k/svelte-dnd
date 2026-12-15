<script lang="ts">
  import BoardDemo from './components/BoardDemo.svelte';
  import ResizerDemo from './components/ResizerDemo.svelte';
  import WrapperDemo from './components/WrapperDemo.svelte';
</script>

<main
  class="mx-auto max-w-[960px] px-4 pt-8 pb-12 font-sans leading-normal text-gray-900"
>
  <h1 class="mb-1 text-4xl font-bold">svelte-dragdealer</h1>
  <p class="mb-0 text-gray-600">
    Drag items between the two columns. Then drag the resizer bar below.
  </p>

  <BoardDemo />
  <ResizerDemo />
  <WrapperDemo />
</main>
