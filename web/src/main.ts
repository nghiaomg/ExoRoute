import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import App from './App';
import './styles.css';

const root = document.getElementById('app');
if (!root) throw new Error('App root element was not found.');

const dispose = render(() => createComponent(App, {}), root);

export default dispose;
