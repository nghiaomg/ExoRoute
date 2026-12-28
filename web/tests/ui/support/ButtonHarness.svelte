<script lang="ts">
  import Button from '../../../src/components/ui/Button.svelte';
  export let onclick: () => void;
  export let label = 'Save';
</script>

<Button type="button" variant="secondary" aria-label="Save" {onclick}>{label}</Button>
