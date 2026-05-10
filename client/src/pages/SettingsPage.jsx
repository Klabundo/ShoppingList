import React, { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, RefreshCw, Save, Share2, Activity, Cpu, Globe, Check, Loader2, Trash2, Database, Calendar, ShoppingCart, Unlink, FolderCog } from 'lucide-react';
import api from '../api';
import { motion } from 'framer-motion';
import TripItem from '../components/TripItem';

export default function SettingsPage() {
  const { settings, setSettings, listId, analyzeTrip, isAnalyzing, optimizeTrip, isOptimizing, manageCategories, isManagingCategories, resetList, hardResetList, fetchTrips, deleteTrip, disconnectAlexa } = useStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [aiProvider, setAiProvider] = useState(settings.aiProvider || 'ollama');
  const [selectedModel, setSelectedModel] = useState(settings.ollamaModel || 'qwen:30b');
  const [selectedUrl, setSelectedUrl] = useState(settings.ollamaUrl || '');
  const [openAiUrl, setOpenAiUrl] = useState(settings.openAiUrl || 'https://api.openai.com');
  const [openAiApiKey, setOpenAiApiKey] = useState(settings.openAiApiKey || '');
  const [openAiModel, setOpenAiModel] = useState(settings.openAiModel || 'gpt-4o-mini');
  const [tripsData, setTripsData] = useState({ trips: [], knowledge: [] });
  const [norishUrl, setNorishUrl] = useState(settings.norishUrl || '');
  const [norishApiKey, setNorishApiKey] = useState(settings.norishApiKey || '');
  const [errorMsg, setErrorMsg] = useState('');
  const [alexaStatus, setAlexaStatus] = useState({ connected: false, configured: false });
  const [alexaMsg, setAlexaMsg] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const [categoryResult, setCategoryResult] = useState(null);

  const fetchModels = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      let baseUrl = selectedUrl || 'http://localhost:11434';
      baseUrl = baseUrl.replace(/\/+$/, '');
      const response = await fetch(`${baseUrl}/api/tags`);
      if (response.ok) {
        const data = await response.json();
        const fetchedModels = data.models || [];
        if (fetchedModels.length === 0) {
          setModels([{ name: "qwen:30b", size: 0 }]);
        } else {
          setModels(fetchedModels);
        }
      } else {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (error) {
      console.error("Failed to fetch models", error);
      setErrorMsg("Verbindung verweigert (CORS oder Ollama nicht erreichbar).");
      setModels([{ name: "Connection Failed", size: 0 }]);
    } finally {
      setLoading(false);
    }
  };

  const checkAlexaStatus = async () => {
    if (!listId) return;
    try {
      const { data } = await api.get(`/lists/${listId}/alexa-status`);
      setAlexaStatus(data);
    } catch (e) {
      console.error('Failed to check Alexa status', e);
    }
  };

  useEffect(() => {
    fetchModels();
    loadTrips();
    checkAlexaStatus();

    // Handle OAuth redirect result
    const alexaConnected = searchParams.get('alexa_connected');
    const alexaError = searchParams.get('alexa_error');
    if (alexaConnected === 'true') {
      setAlexaMsg('Alexa erfolgreich verbunden!');
      checkAlexaStatus();
    } else if (alexaError) {
      setAlexaMsg(`Fehler: ${alexaError}`);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadTrips = async () => {
    const data = await fetchTrips();
    if (data) setTripsData(data);
  };

  const handleDeleteTrip = async (tripId, itemIds) => {
    if (window.confirm('Möchtest du diesen Einkaufsgang wirklich löschen? Er wird dann nicht mehr für Analysen verwendet.')) {
      await deleteTrip(tripId, itemIds);
      loadTrips();
    }
  };

  const handleSave = async () => {
    const updatedSettings = {
      aiProvider: aiProvider,
      ollamaModel: selectedModel,
      ollamaUrl: selectedUrl,
      openAiUrl: openAiUrl,
      openAiApiKey: openAiApiKey,
      openAiModel: openAiModel,
      norishUrl: norishUrl,
      norishApiKey: norishApiKey
    };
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

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.origin + '/?list=' + listId).then(() => {
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    });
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
        <button
          onClick={handleShare}
          className={`p-2.5 rounded-full transition-colors shadow-sm ${
            shareCopied
              ? 'bg-green-100 dark:bg-green-800/40 text-green-600 dark:text-green-400'
              : 'bg-white/50 dark:bg-gray-800/50 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
          }`}
          aria-label="Liste teilen"
        >
          {shareCopied ? <Check size={20} strokeWidth={2.5} /> : <Share2 size={20} />}
        </button>
      </header>

      <div className="p-6 space-y-8 mt-4">
        {/* Analysis Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-4 text-emerald-600 dark:text-emerald-400">
            <Activity size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Einkaufs-Analyse</h2>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
            Analysiere deine vergangenen Einkäufe (anhand der Reihenfolge abgehakter Artikel), um Laufweg-Ineffizienzen zu erkennen. Die KI erstellt dir einen Analyse-Bericht und kann auf Wunsch deine Zonenreihenfolge automatisch anpassen.
          </p>

          <div className="flex flex-col gap-3 mb-4">
            <button
              onClick={async () => {
                await analyzeTrip();
                loadTrips(); // Refresh knowledge after analysis
              }}
              disabled={isAnalyzing || isOptimizing || isManagingCategories}
              className="w-full bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAnalyzing ? (
                <RefreshCw size={20} className="animate-spin" />
              ) : (
                <Activity size={20} />
              )}
              {isAnalyzing ? 'Analysiere...' : 'Einkaufsverhalten analysieren (Bericht erstellen)'}
            </button>
            
            <button
              onClick={optimizeTrip}
              disabled={isAnalyzing || isOptimizing || isManagingCategories}
              className="w-full bg-blue-100 text-blue-700 hover:bg-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isOptimizing ? (
                <RefreshCw size={20} className="animate-spin" />
              ) : (
                <Save size={20} />
              )}
              {isOptimizing ? 'Optimiere...' : 'Zonenreihenfolge anpassen (Laufweg optimieren)'}
            </button>

            <button
              onClick={async () => {
                setCategoryResult(null);
                const result = await manageCategories();
                if (result) setCategoryResult(result);
              }}
              disabled={isAnalyzing || isOptimizing || isManagingCategories}
              className="w-full bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-900/30 dark:text-violet-300 dark:hover:bg-violet-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isManagingCategories ? (
                <RefreshCw size={20} className="animate-spin" />
              ) : (
                <FolderCog size={20} />
              )}
              {isManagingCategories ? 'Analysiere Kategorien...' : 'Kategorien KI-Verwaltung (erstellen / löschen)'}
            </button>
          </div>

          {categoryResult && (
            <div className="mt-4 p-4 bg-violet-50 dark:bg-violet-900/10 rounded-2xl border border-violet-100 dark:border-violet-900/30">
              <h3 className="text-sm font-semibold mb-2 text-violet-800 dark:text-violet-300">KI-Kategorienverwaltung:</h3>
              {categoryResult.summary && (
                <p className="text-xs text-violet-700 dark:text-violet-400 mb-3 leading-relaxed">{categoryResult.summary}</p>
              )}
              {categoryResult.createZones && categoryResult.createZones.length > 0 && (
                <div className="mb-2">
                  <p className="text-xs font-semibold text-green-700 dark:text-green-400 mb-1">Neue Kategorien erstellt:</p>
                  <ul className="text-xs text-green-600 dark:text-green-500 space-y-0.5">
                    {categoryResult.createZones.map(z => (
                      <li key={z.name}>+ {z.name} ({z.items?.length || 0} Artikel)</li>
                    ))}
                  </ul>
                </div>
              )}
              {categoryResult.deleteZones && categoryResult.deleteZones.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-red-700 dark:text-red-400 mb-1">Kategorien gelöscht:</p>
                  <ul className="text-xs text-red-600 dark:text-red-500 space-y-0.5">
                    {categoryResult.deleteZones.map(z => (
                      <li key={z.name}>- {z.name}{z.reason ? ` (${z.reason})` : ''}</li>
                    ))}
                  </ul>
                </div>
              )}
              {(!categoryResult.createZones?.length && !categoryResult.deleteZones?.length) && (
                <p className="text-xs text-gray-500 dark:text-gray-400">Keine Änderungen notwendig.</p>
              )}
            </div>
          )}

          {settings.lastAnalysis && (
            <div className="mt-4 p-4 bg-gray-50 dark:bg-black/30 rounded-2xl border border-gray-100 dark:border-gray-800">
              <h3 className="text-sm font-semibold mb-2 text-gray-700 dark:text-gray-300">Letzte Analyse:</h3>
              <pre className="text-xs whitespace-pre-wrap font-mono text-gray-600 dark:text-gray-400 overflow-x-auto">
                {settings.lastAnalysis}
              </pre>
            </div>
          )}
        </motion.div>

        {/* Trips History & Knowledge Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.22 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-4 text-indigo-600 dark:text-indigo-400">
            <Database size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Wissensdatenbank & Einkäufe</h2>
          </div>

          {tripsData.knowledge && (
            <div className="mb-6 p-4 bg-indigo-50 dark:bg-indigo-900/10 rounded-2xl border border-indigo-100 dark:border-indigo-900/30">
              <h3 className="text-sm font-semibold mb-3 text-indigo-800 dark:text-indigo-300">Gelerntes Wissen über diesen Supermarkt (Context File):</h3>
              <pre className="text-xs font-mono text-indigo-700 dark:text-indigo-400/80 whitespace-pre-wrap overflow-x-auto">
                {tripsData.knowledge}
              </pre>
            </div>
          )}

          <h3 className="text-sm font-semibold mb-3 text-gray-700 dark:text-gray-300">Vergangene Einkaufsgänge (Trips &gt; 5 Artikel):</h3>

          {tripsData.trips.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Keine analysierbaren Einkäufe gefunden.</p>
          ) : (
            <div className="space-y-3">
              {tripsData.trips.map((trip) => (
                <TripItem key={trip.tripId} trip={trip} handleDeleteTrip={handleDeleteTrip} />
              ))}
            </div>
          )}
        </motion.div>

        {/* Norish Integration Section */}
        {/* Norish Integration Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.25 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-4 text-orange-600 dark:text-orange-400">
            <Globe size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Norish Integration</h2>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-5 leading-relaxed">
            Verbinde deinen selbstgehosteten Norish Rezept-Manager, um Einkaufslisten zu importieren.
          </p>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">
                Norish URL
              </label>
              <input
                type="text"
                value={norishUrl}
                onChange={(e) => setNorishUrl(e.target.value)}
                placeholder="https://norish.dein-server.de"
                className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-500/50 transition-colors text-sm font-mono shadow-inner"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">
                API Token
              </label>
              <input
                type="password"
                value={norishApiKey}
                onChange={(e) => setNorishApiKey(e.target.value)}
                placeholder="Norish API Key"
                className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-500/50 transition-colors text-sm font-mono shadow-inner"
              />
            </div>
          </div>
        </motion.div>

        {/* Alexa Integration Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.27 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-4 text-sky-600 dark:text-sky-400">
            <ShoppingCart size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Alexa Shopping List</h2>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 leading-relaxed">
            Importiere deine Alexa-Einkaufsliste. Wenn du Artikel abhakst, werden sie automatisch in Alexa als erledigt markiert.
          </p>

          {alexaMsg && (
            <div className={`mb-4 px-4 py-3 rounded-2xl text-sm font-medium ${alexaMsg.startsWith('Fehler') ? 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400' : 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400'}`}>
              {alexaMsg}
            </div>
          )}

          {!alexaStatus.configured && (
            <div className="mb-4 px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/40 text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
              <strong>Server nicht konfiguriert.</strong> Setze <code className="font-mono bg-amber-100 dark:bg-amber-900/30 px-1 rounded">ALEXA_CLIENT_ID</code> und <code className="font-mono bg-amber-100 dark:bg-amber-900/30 px-1 rounded">ALEXA_CLIENT_SECRET</code> als Umgebungsvariablen (siehe unten für Anleitung).
            </div>
          )}

          <div className="flex items-center gap-3 mb-5">
            <div className={`w-2.5 h-2.5 rounded-full ${alexaStatus.connected ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`} />
            <span className="text-sm text-gray-600 dark:text-gray-400">
              {alexaStatus.connected ? 'Verbunden mit Alexa' : 'Nicht verbunden'}
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {!alexaStatus.connected ? (
              <button
                disabled={!alexaStatus.configured}
                onClick={async () => {
                  try {
                    const { data } = await api.get(`/alexa/oauth/start?listId=${listId}`);
                    window.location.href = data.authUrl;
                  } catch (e) {
                    setAlexaMsg('Fehler beim Starten der Alexa-Verbindung.');
                  }
                }}
                className="w-full bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:hover:bg-sky-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ShoppingCart size={20} />
                Mit Alexa verbinden
              </button>
            ) : (
              <button
                onClick={async () => {
                  if (window.confirm('Alexa-Verbindung wirklich trennen?')) {
                    await disconnectAlexa();
                    setAlexaStatus({ ...alexaStatus, connected: false });
                    setAlexaMsg('Alexa getrennt.');
                  }
                }}
                className="w-full bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors"
              >
                <Unlink size={20} />
                Alexa trennen
              </button>
            )}
          </div>
        </motion.div>

        {/* AI Model Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.3 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-3 mb-6 text-purple-600 dark:text-purple-400">
            <Cpu size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">KI Modell Selector</h2>
          </div>

          <div className="flex gap-2 mb-6 p-1 bg-gray-100 dark:bg-black/40 rounded-2xl">
            <button
              onClick={() => setAiProvider('ollama')}
              className={`flex-1 py-2 px-4 rounded-xl text-sm font-medium transition-all ${aiProvider === 'ollama' ? 'bg-white dark:bg-gray-800 text-purple-700 dark:text-purple-300 shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}
            >
              Ollama (Lokal)
            </button>
            <button
              onClick={() => setAiProvider('openai')}
              className={`flex-1 py-2 px-4 rounded-xl text-sm font-medium transition-all ${aiProvider === 'openai' ? 'bg-white dark:bg-gray-800 text-purple-700 dark:text-purple-300 shadow-sm' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}
            >
              OpenAI / Kompatible
            </button>
          </div>

          <div className="space-y-6">
            {aiProvider === 'ollama' ? (
              <div className="space-y-5 animate-in fade-in slide-in-from-top-2">
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5" /> Ollama URL
                  </label>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mb-2 leading-relaxed">
                    Stelle sicher, dass Ollama per Netzwerk erreichbar ist (OLLAMA_HOST=0.0.0.0) und CORS erlaubt (OLLAMA_ORIGINS="*").
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={selectedUrl}
                      onChange={(e) => setSelectedUrl(e.target.value)}
                      placeholder="http://192.168.x.x:11434"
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
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">Lokale Modelle</label>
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
                    {!models.find(m => m.name === selectedModel) && selectedModel && selectedModel !== 'Connection Failed' && (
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
            ) : (
              <div className="space-y-5 animate-in fade-in slide-in-from-top-2">
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">
                    API Base URL (OpenAI Kompatibel)
                  </label>
                  <input
                    type="text"
                    value={openAiUrl}
                    onChange={(e) => setOpenAiUrl(e.target.value)}
                    placeholder="https://api.openai.com"
                    className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500/50 transition-colors text-sm font-mono shadow-inner"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">
                    API Key
                  </label>
                  <input
                    type="password"
                    value={openAiApiKey}
                    onChange={(e) => setOpenAiApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500/50 transition-colors text-sm font-mono shadow-inner"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-semibold">
                    Modell Name
                  </label>
                  <input
                    type="text"
                    value={openAiModel}
                    onChange={(e) => setOpenAiModel(e.target.value)}
                    placeholder="gpt-4o-mini"
                    className="w-full px-4 py-3 rounded-2xl bg-gray-50 dark:bg-black/40 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-purple-500/50 transition-colors text-sm font-mono shadow-inner"
                  />
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* Reset Section */}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="bg-white dark:bg-[#1e1e1e] rounded-3xl p-6 shadow-sm border border-red-100 dark:border-red-900/30">
          <div className="flex items-center gap-3 mb-4 text-red-600 dark:text-red-400">
            <Trash2 size={24} />
            <h2 className="text-lg font-semibold dark:text-gray-200">Daten bereinigen</h2>
          </div>
          <div className="space-y-4">
            <div>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-3 leading-relaxed">
                Löscht alle Artikel von deiner Liste, behält aber deine Zonen-Einstellungen und gelernten Daten.
              </p>
              <button
                onClick={async () => {
                  if (window.confirm('Möchtest du wirklich alle Artikel von der Liste löschen?')) {
                    await resetList();
                    navigate('/');
                  }
                }}
                className="w-full bg-orange-100 text-orange-700 hover:bg-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:hover:bg-orange-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors"
              >
                <Trash2 size={20} />
                Nur Artikel löschen
              </button>
            </div>

            <div className="pt-4 border-t border-gray-100 dark:border-gray-800">
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-3 leading-relaxed">
                Löscht <strong>alles</strong>: Artikel, KI-Wissen, Einkaufshistorie und Zonen-Einstellungen.
              </p>
              <button
                onClick={async () => {
                  if (window.confirm('WARNUNG: Möchtest du wirklich ALLE Daten (inklusive Einstellungen und KI-Wissen) unwiderruflich löschen?')) {
                    await hardResetList();
                    navigate('/');
                  }
                }}
                className="w-full bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50 font-semibold py-3 rounded-2xl flex items-center justify-center gap-2 transition-colors"
              >
                <Trash2 size={20} />
                Vollständiger Reset (Alle Daten löschen)
              </button>
            </div>
          </div>
        </motion.div>

        <motion.button
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.4 }}
          onClick={handleSave}
          className="w-full bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-700 hover:to-cyan-600 text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 mt-8 shadow-lg shadow-blue-500/30 transform hover:scale-[1.02] active:scale-[0.98] transition-all"
        >
          <Save size={22} strokeWidth={2.5} /> Einstellungen speichern
        </motion.button>
      </div>
    </div>
  );
}
