<script lang="ts">
  import Input from '../../../src/components/ui/Input.svelte';

  let element = $state<HTMLInputElement | null>(null);
</script>

<Input type="file" bind:element ariaLabel="Upload" />
<output data-testid="element-type">{element?.type ?? 'missing'}</output>
