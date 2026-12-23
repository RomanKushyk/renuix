import './no-eval';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { Specimen } from './specimen';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Specimen />
  </StrictMode>,
);
