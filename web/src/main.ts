import { mount } from 'svelte';
import App from './App.svelte';
import './styles.css';
// Tailwind entry (no preflight — see the file header) sits right after the
// legacy global sheet so migrated utilities win over it in the cascade.
import './styles/app-layers.css';

const app = mount(App, { target: document.getElementById('app')! });

export default app;
