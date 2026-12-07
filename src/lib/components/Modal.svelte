<script lang="ts">
  import { afterEvent } from '$lib/afterEvent';

  interface Props {
    open: boolean;
    onClose: () => void;
    title?: string;
    children?: any;
    /**
     * When set, a close keeps this shell in the document and only hides it.
     * Removing the amount form's inputs during the × click aborts the
     * AppImage's WebKit process.
     */
    keepMounted?: boolean;
  }

  let { open = $bindable(false), onClose, title, children, keepMounted = false }: Props = $props();

  function requestClose() {
    if (!open) return;
    afterEvent(() => onClose());
  }

  function handleBackdrop(e: MouseEvent) {
    if (!open) return;
    if (e.target === e.currentTarget) requestClose();
  }

  function handleKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) requestClose();
  }

  function stopPropagation(e: MouseEvent) {
    e.stopImmediatePropagation();
  }
</script>

<svelte:window onkeydown={handleKey} />

{#if open || keepMounted}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    class:invisible={!open}
    class:pointer-events-none={!open}
    aria-hidden={!open}
    inert={!open}
    onclick={handleBackdrop}
  >
    <div class="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden modal" onclick={stopPropagation}>
      {#if title}
        <div class="px-6 pt-5 pb-4 border-b flex items-center justify-between">
          <div class="font-semibold text-lg">{title}</div>
          <button type="button" onclick={requestClose} class="text-slate-400 hover:text-slate-600 text-2xl leading-none pb-1">×</button>
        </div>
      {/if}
      <div class="p-6">
        {@render children?.()}
      </div>
    </div>
  </div>
{/if}