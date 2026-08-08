import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './renderer/styles/app.css';
import App from './renderer/App';
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
