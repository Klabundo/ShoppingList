import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import ListPage from './pages/ListPage';
import SettingsPage from './pages/SettingsPage';
import { useStore } from './store/useStore';
import api from './api';

function AppWrapper() {
  const { listId, setListId, syncWithServer } = useStore();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const initApp = async () => {
      const params = new URLSearchParams(window.location.search);
      const urlListId = params.get('list');

      let currentListId = listId;

      if (urlListId && urlListId !== listId) {
        currentListId = urlListId;
        useStore.setState({
          listId: urlListId,
          items: [],
          syncQueue: [],
          settings: { ollamaModel: 'qwen:30b', ollamaUrl: '' }
        });
      } else if (!currentListId) {
        currentListId = 'default';
        useStore.setState({ listId: 'default' });
      }

      try {
        await api.post('/lists', { id: currentListId });
      } catch (error) {
        console.error("Failed to ensure list exists", error);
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
