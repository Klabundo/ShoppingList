import React, { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw, Save, Share, Sparkles, Activity } from 'lucide-react';
import api from '../api';
import { motion } from 'framer-motion';

export default function SettingsPage() {
  const { settings, setSettings, listId, analyzeTrip, isAnalyzing } = useStore();
  const navigate = useNavigate();
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState(settings.ollamaModel);
  const [selectedUrl, setSelectedUrl] = useState(settings.ollamaUrl || '');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchModels = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data } = await api.get('/models' + (selectedUrl ? `?url=${encodeURIComponent(selectedUrl)}` : ''));
      setModels(data.models || []);
    } catch (error) {
      console.error("Failed to fetch models", error);
      setErrorMsg(error.response?.data?.error || "Verbindung zum Modell-Server fehlgeschlagen.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchModels();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async () => {
    setSettings({ ollamaModel: selectedModel, ollamaUrl: selectedUrl });
    try {
      if (listId) {
        await api.post(`/lists/${listId}/settings`, { settings: { ollamaModel: selectedModel, ollamaUrl: selectedUrl } });
      }
    } catch(err) {
      console.error("Failed to save settings to server", err);
    }
    navigate('/');
  };

  const link = `${window.location.origin}/?list=${listId}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-md mx-auto min-h-screen pb-24 dark:bg-[#121212] transition-colors duration-300">
      <header className="sticky top-0 z-20 glass px-6 py-4 flex items-center justify-between border-b border-gray-200/50 dark:border-gray-800/50">
        <button
          onClick={() => navigate('/')}
          className="p-2.5 bg-white/50 dark:bg-gray-800/50 text-gray-700 dark:text-gray-200 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-sm"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-xl font-semibold tracking-tight dark:text-white">Einstellungen</h1>
        <div className="w-10"></div>
      </header>

      <div className="p-6 space-y-8 mt-4">
        {/* Share Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-4 text-blue-600 dark:text-blue-400">
            <Share size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Mit Familie teilen</h2>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 leading-relaxed">
            Kopiere diesen Link, um zusammen in Echtzeit an der gleichen Einkaufsliste zu arbeiten.
          </p>
          <div
            onClick={handleCopy}
            className="bg-gray-50 dark:bg-black/50 p-4 rounded-2xl text-sm font-mono break-all text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-900 transition-colors"
          >
            {link}
          </div>
          {copied && <p className="text-xs text-green-500 font-medium mt-3 text-center animate-pulse">Link kopiert!</p>}
        </motion.div>

        {/* Analysis Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.1 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-4 text-emerald-600 dark:text-emerald-400">
            <Activity size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Einkaufs-Analyse</h2>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
            Analysiere deinen letzten Einkauf, um Laufweg-Ineffizienzen zu erkennen und deinen Weg durch den Supermarkt zu optimieren.
          </p>

          <button
            onClick={analyzeTrip}
            disabled={isAnalyzing}
            className="w-full bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors mb-4 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isAnalyzing ? (
              <RefreshCw size={20} className="animate-spin" />
            ) : (
              <Activity size={20} />
            )}
            {isAnalyzing ? 'Analysiere...' : 'Einkauf analysieren'}
          </button>

          {settings.lastAnalysis && (
            <div className="mt-4 p-4 bg-gray-50 dark:bg-black/30 rounded-2xl border border-gray-100 dark:border-gray-800">
              <h3 className="text-sm font-semibold mb-2 text-gray-700 dark:text-gray-300">Letzte Analyse:</h3>
              <pre className="text-xs whitespace-pre-wrap font-mono text-gray-600 dark:text-gray-400 overflow-x-auto">
                {settings.lastAnalysis}
              </pre>
            </div>
          )}
        </motion.div>

        {/* AI Model Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center justify-between mb-4 text-purple-600 dark:text-purple-400">
            <div className="flex items-center gap-3">
              <Sparkles size={24} />
              <h2 className="text-lg font-semibold dark:text-gray-200">Ollama KI-Modell</h2>
            </div>
            <button onClick={fetchModels} className="p-2 hover:bg-purple-50 dark:hover:bg-purple-900/30 rounded-full transition-colors" disabled={loading}>
              <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
            Wähle das lokale Sprachmodell und die URL aus, die genutzt werden, um Artikel automatisch einzusortieren und deine Laufwege zu optimieren.
          </p>

          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Ollama URL (Optional)</label>
            <input
              type="text"
              placeholder="z.B. http://192.168.1.100:11434"
              className={`w-full border ${errorMsg ? 'border-red-300 focus:ring-red-500/50' : 'border-gray-200 dark:border-gray-700 focus:ring-purple-500/50'} p-4 rounded-2xl bg-gray-50 dark:bg-black/50 text-gray-800 dark:text-gray-200 focus:ring-2 outline-none transition-all shadow-inner font-medium`}
              value={selectedUrl}
              onChange={(e) => setSelectedUrl(e.target.value)}
              onBlur={fetchModels}
            />
            {errorMsg && (
              <p className="text-red-500 text-sm mt-2">{errorMsg}</p>
            )}
          </div>

          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">KI Modell</label>
          <select
            className="w-full border border-gray-200 dark:border-gray-700 p-4 rounded-2xl bg-gray-50 dark:bg-black/50 text-gray-800 dark:text-gray-200 focus:ring-2 focus:ring-purple-500/50 outline-none transition-all shadow-inner font-medium appearance-none"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
          >
            {models.length > 0 ? (
              <>
                {!models.find(m => m.name === selectedModel) && (
                  <option value={selectedModel}>{selectedModel}</option>
                )}
                {models.map(m => (
                  <option key={m.name} value={m.name}>{m.name}</option>
                ))}
              </>
            ) : (
              <>
                {selectedModel !== "qwen:30b" && (
                  <option value={selectedModel}>{selectedModel}</option>
                )}
                <option value="qwen:30b">qwen:30b (Standard)</option>
              </>
            )}
          </select>
        </motion.div>

        <motion.button
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.3 }}
          onClick={handleSave}
          className="w-full bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-700 hover:to-cyan-600 text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 mt-8 shadow-lg shadow-blue-500/30 transform hover:scale-[1.02] active:scale-[0.98] transition-all"
        >
          <Save size={22} strokeWidth={2.5} /> Einstellungen speichern
        </motion.button>
      </div>
    </div>
  );
}
