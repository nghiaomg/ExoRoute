<script lang="ts">
  import Input from '../../../src/components/ui/Input.svelte';

  let selected = $state('first');
</script>

<label><Input type="radio" bind:group={selected} value="first" ariaLabel="First option" /></label>
<label><Input type="radio" bind:group={selected} value="second" ariaLabel="Second option" /></label>
<output data-testid="selected-option">{selected}</output>
