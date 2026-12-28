<script lang="ts">
  import PasswordInput from '../../../src/components/ui/PasswordInput.svelte';

  let value = $state('initial');
</script>

<PasswordInput label="Admin password" bind:value visibilityToggleLabel="Toggle password visibility" input={{ required: true, autocomplete: 'current-password' }} />
<output data-testid="password-value">{value}</output>
