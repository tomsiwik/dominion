<script lang="ts">
	let count = $state(0);
</script>

<h1>Svelte</h1>
<button onclick={() => count++}>Count: {count}</button>
