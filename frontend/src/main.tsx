import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, I18nProvider, ThemeProvider, ToastProvider } from '@/app/providers';
import { PwaProvider, PwaStatusBanners } from '@/app/pwa';
import { ToastViewport } from '@/components/feedback';
import '@/styles/globals.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <ToastProvider>
          <AuthProvider>
            <PwaProvider>
              <PwaStatusBanners />
              <App />
              <ToastViewport />
            </PwaProvider>
          </AuthProvider>
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
