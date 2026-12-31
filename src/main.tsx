import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@monority/ui/theme-provider';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ThemeProvider
    defaultTheme="dark"
    defaultFont="jakarta"
    defaultDepth="flat"
    defaultBorder="subtle"
    defaultDensity="compact"
  >
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </ThemeProvider>
);
