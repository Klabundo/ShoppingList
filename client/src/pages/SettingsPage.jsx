import React, { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw, Save } from 'lucide-react';
import api from '../api';

export default function SettingsPage() {
  const { settings, setSettings, listId } = useStore();
  const navigate = useNavigate();
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState(settings.ollamaModel);

  const fetchModels = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/models');
      setModels(data.models || []);
    } catch (error) {
      console.error("Failed to fetch models", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchModels();
  }, []);

  const handleSave = async () => {
    setSettings({ ollamaModel: selectedModel });
    try {
      if (listId) {
        await api.post(`/lists/${listId}/settings`, { settings: { ollamaModel: selectedModel } });
      }
    } catch(err) {
      console.error("Failed to save settings to server");
    }
    navigate('/');
  };

  return (
    <div className="max-w-md mx-auto bg-white min-h-screen">
      <header className="p-4 border-b flex items-center justify-between">
        <button onClick={() => navigate('/')} className="p-2 text-gray-600 hover:bg-gray-100 rounded-full">
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-xl font-bold text-gray-800">Einstellungen</h1>
        <div className="w-10"></div>
      </header>

      <div className="p-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold mb-2">Listen-ID (Link)</h2>
          <div className="bg-gray-100 p-3 rounded-lg text-sm font-mono break-all text-gray-600 border">
            {window.location.origin}/?list={listId}
          </div>
          <p className="text-xs text-gray-500 mt-2">Kopiere diesen Link, um die Liste mit anderen zu teilen.</p>
        </div>

        <div>
          <div className="flex justify-between items-center mb-2">
            <h2 className="text-lg font-semibold">Ollama KI-Modell</h2>
            <button onClick={fetchModels} className="text-blue-600 p-1 hover:bg-blue-50 rounded" disabled={loading}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          <select
            className="w-full border p-3 rounded-lg bg-gray-50 focus:ring-2 focus:ring-blue-500 outline-none"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
          >
            {models.length > 0 ? (
              models.map(m => (
                <option key={m.name} value={m.name}>{m.name}</option>
              ))
            ) : (
              <option value="qwen:30b">qwen:30b (Fallback)</option>
            )}
          </select>
          <p className="text-xs text-gray-500 mt-2">Dieses Modell wird genutzt, um die Supermarkt-Laufwege intelligent zu sortieren.</p>
        </div>

        <button
          onClick={handleSave}
          className="w-full bg-blue-600 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 mt-8 hover:bg-blue-700 transition"
        >
          <Save size={20} /> Speichern
        </button>
      </div>
    </div>
  );
}
