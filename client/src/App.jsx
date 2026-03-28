import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate } from 'react-router-dom';
import ListPage from './pages/ListPage';
import SettingsPage from './pages/SettingsPage';
import { useStore } from './store/useStore';
import api from './api';

function AppWrapper() {
  const { listId, setListId, syncWithServer } = useStore();
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const initApp = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      let idFromUrl = urlParams.get('list');

      if (idFromUrl) {
        setListId(idFromUrl);
      } else if (!listId) {
        // Create new list
        const newId = Math.random().toString(36).substring(2, 10);
        try {
          await api.post('/lists', { id: newId });
          setListId(newId);
          navigate(`/?list=${newId}`, { replace: true });
        } catch (error) {
          console.error("Failed to create list", error);
        }
      } else if (listId && !idFromUrl) {
         navigate(`/?list=${listId}`, { replace: true });
      }

      await syncWithServer();
      setLoading(false);
    };

    initApp();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return <div className="flex justify-center items-center h-screen bg-gray-50"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div></div>;
  }

  return (
    <Routes>
      <Route path="/" element={<ListPage />} />
      <Route path="/settings" element={<SettingsPage />} />
    </Routes>
  );
}

function App() {
  return (
    <Router>
      <AppWrapper />
    </Router>
  );
}

export default App;
