import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './utils/flowerWordPoints';
import { usePortfolioStore } from './store/usePortfolioStore';

if (typeof window !== 'undefined') {
  window.__lumaAssetsV149 = window.__lumaAssetsV149 || {};
  window.__setFlowerWord = (word) => usePortfolioStore.getState().setFlowerWord(word);
  window.__pondMode = {
    setWord: (word) => usePortfolioStore.getState().setFlowerWord(word),
    getWord: () => usePortfolioStore.getState().flowerWord
  };
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
