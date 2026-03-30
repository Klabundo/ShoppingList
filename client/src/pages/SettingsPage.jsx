import React, { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw, Save, Share, Sparkles, Activity, Cpu, Globe, Key, Check, Loader2 } from 'lucide-react';

const OPENAI_MODELS = [
  { id: 'gpt-4o', name: 'GPT-4o', description: 'Fast' },
  { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', description: 'Fast responses' },
  { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo', description: 'Efficient' },
];
import api from '../api';
import { motion } from 'framer-motion';

export default function SettingsPage() {
  const { settings, setSettings, listId, analyzeTrip, isAnalyzing } = useStore();
  const navigate = useNavigate();
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [provider, setProvider] = useState(settings.provider || 'ollama');
  const [apiKey, setApiKey] = useState(settings.apiKey || '');
  const [selectedModel, setSelectedModel] = useState(settings.ollamaModel || 'qwen:30b');
  const [selectedUrl, setSelectedUrl] = useState(settings.ollamaUrl || '');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchModels = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data } = await api.get('/models' + (selectedUrl ? `?url=${encodeURIComponent(selectedUrl)}` : ''));
      const fetchedModels = data.models || [];
      if (fetchedModels.length === 0) {
        setModels([{ name: "qwen:30b", size: 0 }]);
      } else {
        setModels(fetchedModels);
      }
    } catch (error) {
      console.error("Failed to fetch models", error);
      setErrorMsg(error.response?.data?.error || "Verbindung fehlgeschlagen.");
      setModels([{ name: "Connection Failed", size: 0 }]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchModels();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async () => {
    const updatedSettings = { ollamaModel: selectedModel, ollamaUrl: selectedUrl, provider, apiKey };
    setSettings(updatedSettings);
    try {
      if (listId) {
        await api.post(`/lists/${listId}/settings`, { settings: updatedSettings });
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
          <div className="flex items-center gap-3 mb-6 text-purple-600 dark:text-purple-400">
            <Cpu size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">KI Modell Selector</h2>
          </div>

          <div className="space-y-6">
            {/* Provider Selection */}
            <div className="space-y-3">
              <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">Provider</label>
              <div className="flex gap-2">
                {['openai', 'ollama'].map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      setProvider(p);
                      const newModel = p === 'openai' ? 'gpt-4o' : (models[0]?.name && models[0]?.name !== 'Connection Failed' ? models[0].name : 'qwen:30b');
                      setSelectedModel(newModel);
                    }}
                    className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-2xl text-sm transition-all duration-300 border ${
                      provider === p
                        ? 'bg-purple-100 border-purple-300 text-purple-700 dark:bg-purple-900/40 dark:border-purple-500/50 dark:text-purple-300 font-semibold shadow-sm'
                        : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100 dark:bg-black/30 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-black/50'
                    }`}
                  >
                    {p === 'openai' ? <Sparkles className="w-4 h-4" /> : <Cpu className="w-4 h-4" />}
                    <span className="capitalize">{p}</span>
                    {provider === p && <Check className="w-4 h-4" />}
                  </button>
                ))}
              </div>
            </div>

            {/* Provider Settings */}
            {provider === 'openai' ? (
              <div className="space-y-5 animate-in fade-in slide-in-from-top-2">
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold flex items-center gap-2">
                    <Key className="w-3.5 h-3.5" /> API Key
                  </label>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500/50 transition-colors font-medium shadow-inner"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">Model</label>
                  <div className="space-y-2">
                    {OPENAI_MODELS.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => setSelectedModel(m.id)}
                        className={`w-full flex items-center justify-between p-4 rounded-2xl text-left border transition-all ${
                          selectedModel === m.id 
                            ? 'bg-purple-100 border-purple-300 dark:bg-purple-900/30 dark:border-purple-500/40 shadow-sm' 
                            : 'bg-gray-50 border-gray-200 hover:bg-gray-100 dark:bg-black/30 dark:border-gray-700 dark:hover:bg-black/50'
                        }`}
                      >
                        <div>
                          <span className={`text-sm font-semibold ${selectedModel === m.id ? 'text-purple-700 dark:text-purple-300' : 'text-gray-700 dark:text-gray-300'}`}>{m.name}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-500 ml-2">{m.description}</span>
                        </div>
                        {selectedModel === m.id && <Check className="w-5 h-5 text-purple-600 dark:text-purple-400" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5 animate-in fade-in slide-in-from-top-2">
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5" /> Ollama URL
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={selectedUrl}
                      onChange={(e) => setSelectedUrl(e.target.value)}
                      placeholder="http://localhost:11434"
                      className="flex-1 px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500/50 transition-colors text-sm font-mono shadow-inner"
                    />
                    <button
                      onClick={fetchModels}
                      className="px-4 rounded-2xl bg-purple-100 text-purple-600 hover:bg-purple-200 dark:bg-purple-900/40 dark:text-purple-400 dark:hover:bg-purple-900/60 transition-colors shadow-sm focus:outline-none"
                    >
                      {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <RefreshCw className="w-5 h-5" />}
                    </button>
                  </div>
                  {errorMsg && <p className="text-red-500 text-xs font-semibold mt-1 px-1">{errorMsg}</p>}
                </div>
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">Local Models</label>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {models.map((m) => (
                      <button
                        key={m.name}
                        onClick={() => {
                          if (m.name !== "Connection Failed") {
                            setSelectedModel(m.name);
                          }
                        }}
                        disabled={m.name === "Connection Failed"}
                        className={`w-full flex items-center justify-between p-4 rounded-2xl text-left border transition-all ${
                          selectedModel === m.name 
                            ? 'bg-purple-100 border-purple-300 dark:bg-purple-900/30 dark:border-purple-500/40 shadow-sm' 
                            : 'bg-gray-50 border-gray-200 hover:bg-gray-100 dark:bg-black/30 dark:border-gray-700 dark:hover:bg-black/50'
                        } ${m.name === "Connection Failed" ? 'opacity-50 cursor-not-allowed border-red-300 dark:border-red-900/50' : ''}`}
                      >
                        <div>
                          <span className={`text-sm font-mono font-medium ${m.name === "Connection Failed" ? 'text-red-500' : (selectedModel === m.name ? 'text-purple-700 dark:text-purple-300' : 'text-gray-700 dark:text-gray-300')}`}>{m.name}</span>
                          {m.size > 0 && <span className="text-xs text-gray-400 dark:text-gray-500 ml-2">{(m.size / 1e9).toFixed(1)} GB</span>}
                        </div>
                        {selectedModel === m.name && m.name !== "Connection Failed" && <Check className="w-5 h-5 text-purple-600 dark:text-purple-400" />}
                      </button>
                    ))}
                    {!models.find(m => m.name === selectedModel) && provider === 'ollama' && selectedModel && selectedModel !== 'Connection Failed' && (
                       <button
                         onClick={() => setSelectedModel(selectedModel)}
                         className="w-full flex items-center justify-between p-4 rounded-2xl text-left border bg-purple-100 border-purple-300 dark:bg-purple-900/30 dark:border-purple-500/40 shadow-sm"
                       >
                         <div>
                           <span className="text-sm font-mono font-medium text-purple-700 dark:text-purple-300">{selectedModel}</span>
                           <span className="text-xs text-gray-400 dark:text-gray-500 ml-2">(Gespeichert)</span>
                         </div>
                         <Check className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                       </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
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
