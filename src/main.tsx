import {createRoot} from 'react-dom/client';
import App from './app/App.tsx';
import {CaseErrorBoundary} from './ui/common/CaseErrorBoundary';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <CaseErrorBoundary variant="root">
    <App />
  </CaseErrorBoundary>
);
