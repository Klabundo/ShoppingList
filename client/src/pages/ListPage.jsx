import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { Plus, Check, Trash2, Settings, ChevronDown, ChevronUp, Sparkles, Share2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';

// Icons for each zone
const ZONE_ICONS = {
  'Eingang / Obst & Gemüse': '🥦',
  'Kühlregal': '🧀',
  'Tiefkühl': '❄️',
  'Getränke': '🥤',
  'Kasse / Unbekannt': '🛒',
};

function SwipeableItem({ item, toggleItem, deleteItem }) {
  const [startX, setStartX] = useState(null);
  const [offsetX, setOffsetX] = useState(0);
  const itemRef = useRef(null);

  const handleTouchStart = (e) => {
    setStartX(e.touches[0].clientX);
  };

  const handleTouchMove = (e) => {
    if (startX === null) return;
    const currentX = e.touches[0].clientX;
    const diffX = currentX - startX;

    // Only allow swiping left
    if (diffX < 0) {
      setOffsetX(diffX);
    }
  };

  const handleTouchEnd = () => {
    // If swiped far enough left (e.g., -100px), trigger delete
    if (offsetX < -100) {
      setOffsetX(-window.innerWidth); // Animate completely out
      setTimeout(() => deleteItem(item.id), 200); // Wait for animation
    } else {
      setOffsetX(0); // Snap back
    }
    setStartX(null);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: -100, transition: { duration: 0.2 } }}
      whileHover={{ scale: 1.01 }}
      whileTap={{ scale: 0.99 }}
      className="relative overflow-hidden rounded-2xl shadow-sm group"
    >
      {/* Background Delete Button (revealed on swipe) */}
      <div
        className="absolute inset-y-0 right-0 w-24 bg-red-500 rounded-2xl flex items-center justify-end pr-5 text-white transition-opacity duration-200"
        style={{ opacity: offsetX < 0 ? 1 : 0 }}
      >
        <Trash2 size={22} />
      </div>

      {/* Foreground List Item */}
      <div
        ref={itemRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: startX === null ? 'transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275)' : 'none'
        }}
        className={`flex items-center justify-between p-4 rounded-2xl border ${
          item.checked
            ? 'bg-gray-50 border-transparent dark:bg-gray-800 dark:border-gray-700'
            : 'bg-white border-gray-100 dark:bg-[#1e1e1e] dark:border-gray-800 shadow-sm'
        }`}
      >
        <div className="flex items-center gap-4 flex-1 cursor-pointer" onClick={() => toggleItem(item.id)}>
          {/* Checkbox circle */}
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300 shadow-inner flex-shrink-0 ${
              item.checked
                ? 'bg-blue-500 text-white'
                : 'border-2 border-gray-300 dark:border-gray-600 bg-transparent'
            }`}
          >
            {item.checked && (
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 20 }}
              >
                <Check size={16} strokeWidth={3} />
              </motion.div>
            )}
          </div>

          {/* Text */}
          <span className={`text-lg font-medium tracking-tight transition-all duration-300 ${
            item.checked
              ? 'text-gray-400 dark:text-gray-500 line-through'
              : 'text-gray-800 dark:text-gray-100'
          }`}>
            {item.name}
            {item.quantity && (
              <span className={`text-sm font-normal ml-2 ${
                item.checked ? 'text-gray-400 dark:text-gray-600' : 'text-gray-500 dark:text-gray-400'
              }`}>
                ({item.quantity})
              </span>
            )}
          </span>
        </div>

        {/* Desktop Delete Button (visible on hover) */}
        <button
          onClick={(e) => { e.stopPropagation(); deleteItem(item.id); }}
          className="hidden sm:flex opacity-0 group-hover:opacity-100 transition-opacity p-2 text-gray-400 hover:text-red-500 rounded-full hover:bg-red-50 dark:hover:bg-red-900/20"
          aria-label="Artikel löschen"
        >
          <Trash2 size={20} />
        </button>
      </div>
    </motion.div>
  );
}

export default function ListPage() {
  const { items, addItem, toggleItem, deleteItem, zones, syncWithServer, isSorting, sortProgress, sortTotal, sortItems, addTestData, importFromNorish, isImportingNorish, importFromAlexa, isImportingAlexa, settings, isFetchingSuggestions, fetchSuggestions } = useStore();
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('');
  const [isDoneCollapsed, setIsDoneCollapsed] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [shareCopied, setShareCopied] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    syncWithServer();
    const interval = setInterval(syncWithServer, 10000); // Sync every 10s if online
    return () => clearInterval(interval);
  }, [syncWithServer]);

  const handleAdd = (e) => {
    e.preventDefault();
    const input = newItemName.trim();
    if (input) {
      let name = input;
      let quantity = newItemQty;

      // Simple regex to parse things like "2x Pizza", "Pizza 2x", "Äpfel 2kg", "2kg Äpfel"
      const qtyPattern = /^(\d+(?:[.,]\d+)?\s*(?:x|kg|g|L|ml|Stück|Packung|Laib|Dose|Flasche|Gramm|Liter|Stk|Tafel|Tafeln|Becher|Glas|Gläser|Staude|Bund|Netz|Kasten))(?:\s+(.*))?$/i;
      const qtyPatternEnd = /^(.*(?:[^\s\d]))\s+(\d+(?:[.,]\d+)?\s*(?:x|kg|g|L|ml|Stück|Packung|Laib|Dose|Flasche|Gramm|Liter|Stk|Tafel|Tafeln|Becher|Glas|Gläser|Staude|Bund|Netz|Kasten))$/i;

      const matchStart = input.match(qtyPattern);
      const matchEnd = input.match(qtyPatternEnd);

      if (!quantity) {
        if (matchStart) {
          quantity = matchStart[1].trim();
          name = matchStart[2] ? matchStart[2].trim() : name;
        } else if (matchEnd) {
          name = matchEnd[1].trim();
          quantity = matchEnd[2].trim();
        }
      }

      addItem(name, quantity);
      setNewItemName('');
      setNewItemQty('');
    }
  };

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    });
  };

  const groupedItems = zones.reduce((acc, zone) => {
    acc[zone] = items.filter(item => item.zone === zone && !item.checked);
    return acc;
  }, {});

  const twoDaysAgo = new Date();
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);

  const doneItems = items.filter(item => {
    if (!item.checked) return false;
    if (!item.checked_at) return true; // keep if no timestamp
    return new Date(item.checked_at) >= twoDaysAgo;
  });

  const allDoneItemsForProgress = items.filter(item => item.checked);
  const progress = items.length === 0 ? 0 : Math.round((allDoneItemsForProgress.length / items.length) * 100);

  const handleLoadSuggestions = async () => {
    const fetchedSuggestions = await fetchSuggestions();
    setSuggestions(fetchedSuggestions);
  };

  const showImportButtons = settings.norishUrl && settings.norishApiKey || settings.alexaConnected;

  return (
    <div className="max-w-md mx-auto min-h-screen pb-24 transition-colors duration-300 dark:bg-[#121212]">
      {/* Sticky Header with Glassmorphism */}
      <header className="sticky top-0 z-20 glass px-6 py-4 flex justify-between items-center border-b border-gray-200/50 dark:border-gray-800/50">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-gray-700 dark:text-gray-300">Smart Shop</h1>
            {items.length > 0 && (
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                {allDoneItemsForProgress.length}/{items.length} erledigt
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <AnimatePresence mode="wait">
            <motion.button
              key={shareCopied ? 'copied' : 'share'}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: 0.15 }}
              onClick={handleShare}
              className={`p-2.5 rounded-full transition-colors shadow-sm ${
                shareCopied
                  ? 'bg-green-100 dark:bg-green-800/40 text-green-600 dark:text-green-400'
                  : 'bg-white/50 dark:bg-gray-800/50 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
              aria-label="Liste teilen"
            >
              {shareCopied ? <Check size={20} strokeWidth={2.5} /> : <Share2 size={20} />}
            </motion.button>
          </AnimatePresence>
          <button
            onClick={() => navigate('/settings')}
            className="p-2.5 bg-white/50 dark:bg-gray-800/50 text-gray-700 dark:text-gray-200 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-sm"
          >
            <Settings size={22} />
          </button>
        </div>
      </header>

      {/* Progress bar underneath header */}
      <div className="h-1.5 w-full bg-gray-200 dark:bg-gray-800">
        <motion.div
          className="h-1.5 bg-gradient-to-r from-blue-500 to-cyan-400"
          initial={false}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        />
      </div>

      <div className="px-5 pt-6">
        {/* Input */}
        <form onSubmit={handleAdd} className="mb-8 flex gap-3">
          <input
            type="text"
            placeholder="Neuer Artikel (z.B. 2x Milch 1L)"
            className="flex-1 p-4 rounded-2xl text-lg font-medium shadow-sm border border-transparent bg-white dark:bg-[#1e1e1e] dark:text-white dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all placeholder:font-normal"
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
          />
          <button
            type="submit"
            className="bg-gradient-to-br from-blue-500 to-blue-600 text-white p-4 rounded-2xl shadow-md shadow-blue-500/30 flex items-center justify-center hover:scale-105 active:scale-95 transition-all"
          >
            <Plus size={26} strokeWidth={2.5} />
          </button>
        </form>

        {/* List by zones */}
        <div className="pb-8">
          <AnimatePresence>
            {zones.map(zone => {
              if (groupedItems[zone] && groupedItems[zone].length > 0) {
                const icon = ZONE_ICONS[zone] || '📦';
                return (
                  <motion.div layout key={zone} className="mb-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <div className="flex justify-between items-center pb-2 mb-3 px-1">
                      <h2 className="font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-widest text-[11px] flex items-center gap-1.5">
                        <span>{icon}</span>
                        <span>{zone}</span>
                      </h2>
                      {zone === 'Kasse / Unbekannt' && (
                        <button
                          onClick={() => sortItems()}
                          disabled={isSorting}
                          className="text-xs font-medium px-3 py-1 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 hover:bg-blue-200 dark:hover:bg-blue-800/40 transition-colors disabled:opacity-50 flex items-center gap-1 min-w-[100px] justify-center"
                        >
                          {isSorting && <div className="w-3 h-3 border-2 border-blue-600 dark:border-blue-400 border-t-transparent rounded-full animate-spin"></div>}
                          {isSorting ? `Sortiere (${sortProgress}/${sortTotal})` : 'Sortieren'}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1">
                      <AnimatePresence>
                        {groupedItems[zone].map(item => (
                          <SwipeableItem key={item.id} item={item} toggleItem={toggleItem} deleteItem={deleteItem} />
                        ))}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                );
              }
              return null;
            })}
          </AnimatePresence>

          {/* Import Buttons */}
          {showImportButtons && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-2 mb-8 px-1">
              {settings.norishUrl && settings.norishApiKey && (
                <button
                  onClick={async () => {
                    await importFromNorish();
                    syncWithServer();
                  }}
                  disabled={isImportingNorish || isSorting}
                  className="px-6 py-2.5 w-full bg-orange-50 text-orange-600 hover:bg-orange-100 dark:bg-orange-900/20 dark:text-orange-400 dark:hover:bg-orange-900/40 rounded-2xl text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {(isImportingNorish || isSorting) ? (
                    <div className="w-4 h-4 border-2 border-orange-600 dark:border-orange-400 border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12h10"/><path d="M9 8v8"/><path d="M15 8v8"/><path d="M22 12h-3"/><path d="m19 9-3 3 3 3"/></svg>
                  )}
                  {isImportingNorish ? 'Importiere...' : isSorting ? `Sortiere (${sortProgress}/${sortTotal})` : 'Norish Liste laden & sortieren'}
                </button>
              )}

              {settings.alexaConnected && (
                <button
                  onClick={async () => {
                    await importFromAlexa();
                    syncWithServer();
                  }}
                  disabled={isImportingAlexa || isSorting}
                  className="px-6 py-2.5 w-full bg-sky-50 text-sky-600 hover:bg-sky-100 dark:bg-sky-900/20 dark:text-sky-400 dark:hover:bg-sky-900/40 rounded-2xl text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {(isImportingAlexa || isSorting) ? (
                    <div className="w-4 h-4 border-2 border-sky-600 dark:border-sky-400 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>
                  )}
                  {isImportingAlexa ? 'Importiere...' : isSorting ? `Sortiere (${sortProgress}/${sortTotal})` : 'Alexa Liste laden & sortieren'}
                </button>
              )}
            </motion.div>
          )}

          {/* Empty State */}
          {items.length === 0 && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center justify-center pt-12 pb-8 text-center px-4">
              <div className="w-20 h-20 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center mb-4 text-4xl">
                🛒
              </div>
              <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200 mb-2">Liste ist leer</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">Tippe oben einen Artikel ein oder lade Testdaten.</p>
              <button
                onClick={() => {
                   addTestData();
                   syncWithServer();
                }}
                className="px-6 py-2.5 bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-900/20 dark:text-blue-400 dark:hover:bg-blue-900/40 rounded-full text-sm font-medium transition-colors"
              >
                Testdaten einfügen
              </button>
            </motion.div>
          )}

          {/* Done Section */}
          <AnimatePresence>
            {doneItems.length > 0 && (
              <motion.div layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-10 pt-6 border-t border-gray-200 dark:border-gray-800">
                <div
                  className="flex justify-between items-center pb-2 mb-3 px-1 cursor-pointer"
                  onClick={() => setIsDoneCollapsed(!isDoneCollapsed)}
                >
                  <h2 className="font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-widest text-[11px] flex items-center gap-1.5">
                    <span>✅</span>
                    <span>Erledigt ({doneItems.length})</span>
                  </h2>
                  <button className="text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300">
                    {isDoneCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
                  </button>
                </div>

                <AnimatePresence>
                  {!isDoneCollapsed && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="space-y-1 opacity-70 overflow-hidden"
                    >
                      <AnimatePresence>
                        {doneItems.map(item => (
                          <SwipeableItem key={item.id} item={item} toggleItem={toggleItem} deleteItem={deleteItem} />
                        ))}
                      </AnimatePresence>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>

          {/* AI Suggestions Section */}
          <div className="mt-12 mb-8 flex flex-col items-center">
             {suggestions.length === 0 ? (
                <button
                  onClick={handleLoadSuggestions}
                  disabled={isFetchingSuggestions}
                  className="px-5 py-2.5 rounded-full bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-900/20 dark:text-indigo-400 dark:hover:bg-indigo-900/40 text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isFetchingSuggestions ? (
                    <div className="w-4 h-4 border-2 border-indigo-600 dark:border-indigo-400 border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <Sparkles size={16} />
                  )}
                  {isFetchingSuggestions ? 'Lade Vorschläge...' : 'KI Vorschläge laden'}
                </button>
             ) : (
                <div className="w-full">
                  <div className="flex items-center gap-2 mb-3 px-2 text-indigo-600 dark:text-indigo-400">
                    <Sparkles size={16} />
                    <h3 className="text-sm font-semibold">Vorschläge für dich</h3>
                  </div>
                  <div className="flex overflow-x-auto pb-4 pt-1 px-2 -mx-2 gap-2 hide-scrollbar">
                     {suggestions.map((s, idx) => (
                       <button
                         key={idx}
                         onClick={() => {
                           addItem(s);
                           setSuggestions(suggestions.filter(item => item !== s));
                         }}
                         className="flex-none px-4 py-2 bg-white dark:bg-[#1e1e1e] border border-indigo-100 dark:border-indigo-900/50 rounded-full text-sm shadow-sm hover:shadow-md hover:border-indigo-300 dark:hover:border-indigo-700 transition-all text-gray-700 dark:text-gray-300 whitespace-nowrap"
                       >
                         + {s}
                       </button>
                     ))}
                  </div>
                </div>
             )}
          </div>
        </div>
      </div>
    </div>
  );
}
