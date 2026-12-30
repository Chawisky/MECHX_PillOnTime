import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/styles.css';
import { UiProvider } from './state/ui.jsx';
import { DataProvider } from './state/data.jsx';
import App from './App.jsx';
import { LoginGate } from './components/LoginGate.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LoginGate>
      <UiProvider>
        <DataProvider>
          <App />
        </DataProvider>
      </UiProvider>
    </LoginGate>
  </React.StrictMode>,
);
