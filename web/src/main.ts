import { mount } from 'svelte';
import App from './App.svelte';
import './styles.css';
// Tailwind entry (no preflight — see the file header) and the ordered theme
// layer manifest load after the legacy global sheets.
import './styles/app-layers.css';

const app = mount(App, { target: document.getElementById('app')! });

export default app;
