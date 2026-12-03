import React from 'react';
import { createRoot } from 'react-dom/client';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';
import Layout from './components/Layout';
import VideosPage from './pages/VideosPage';
import './styles/tokens.css';
import './pricing.css';
import './app-shell.css';
import { trackPageView } from './lib/analytics.js';
import { isVideosEnabled } from './lib/features';

trackPageView();

const el = document.getElementById('videos-root');

async function mountWhenAllowed() {
  if (!el) return;

  // Global kill switch — redirect home while the video library is disabled.
  try {
    const videosEnabled = await isVideosEnabled();
    if (!videosEnabled) {
      window.location.replace('/');
      return;
    }
  } catch {
    /* proceed (flag read failed) */
  }

  onAuthStateChanged(auth, (user) => {
    if (!user) {
      window.location.replace('/login?from=/video-library');
      return;
    }
    createRoot(el).render(
      <React.StrictMode>
        <Layout currentPath="/video-library" shell="v6">
          <VideosPage />
        </Layout>
      </React.StrictMode>
    );
  });
}

void mountWhenAllowed();
