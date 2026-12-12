import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Harness } from './harness';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

// `/?harness=…` opens the test stand of the core instead of the playground.
const harness = new URLSearchParams(location.search).has('harness');

createRoot(container).render(<StrictMode>{harness ? <Harness /> : <App />}</StrictMode>);
