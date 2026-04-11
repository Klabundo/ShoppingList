import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '../api';

const generateId = () => Math.random().toString(36).substring(2, 9);

const parseQty = (q) => {
  if (!q) return null;
  const match = String(q).trim().match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/i);
  if (match) {
    return { num: parseFloat(match[1].replace(',', '.')), unit: match[2].trim().toLowerCase(), originalUnit: match[2].trim() };
  }
  return null;
};

const mergeQuantities = (q1, q2) => {
  if (!q1 && !q2) return "2x";

  let str1 = q1 || "1x";
  let str2 = q2 || "1x";

  const p1 = parseQty(str1);
  const p2 = parseQty(str2);

  if (p1 && p2 && p1.unit === p2.unit) {
      const sum = p1.num + p2.num;
      const sumStr = Number.isInteger(sum) ? sum.toString() : sum.toFixed(2).replace('.', ',');
      const unitStr = p1.originalUnit || p2.originalUnit;
      return unitStr ? `${sumStr}${unitStr === 'x' ? 'x' : ' ' + unitStr}` : sumStr;
  } else {
      if (!q1) return q2;
      if (!q2) return q1;
      return `${q1} + ${q2}`;
  }
};

export const useStore = create(
  persist(
    (set, get) => ({
      listId: 'default',
      items: [],
      zones: ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'],
      settings: {
        ollamaModel: 'qwen:30b',
        ollamaUrl: '',
      },
      syncQueue: [], // Stores changes to push when online
      isSorting: false,
      sortProgress: 0,
      sortTotal: 0,
      isAnalyzing: false,
      isOptimizing: false,
      isManagingCategories: false,
      isImportingNorish: false,
      isImportingAlexa: false,
      isFetchingSuggestions: false,

      setListId: (id) => set({ listId: id }),

      setSettings: (newSettings) => {
        set((state) => ({
          settings: { ...state.settings, ...newSettings }
        }));

        // Asynchronously persist to backend if a listId is present
        const { listId, settings } = get();
        if (listId && listId !== 'default') {
          api.post(`/lists/${listId}/settings`, { settings }).catch(err => {
            console.error("Failed to auto-save settings to server", err);
          });
        }
      },

      addItem: (name, quantity = '') => set((state) => {
        const existingItem = state.items.find(
          item => !item.checked && item.name.trim().toLowerCase() === name.trim().toLowerCase()
        );

        if (existingItem) {
          const newQuantity = mergeQuantities(existingItem.quantity, quantity);
          const updatedItem = { ...existingItem, quantity: newQuantity };

          return {
            items: state.items.map(item => item.id === existingItem.id ? updatedItem : item),
            syncQueue: [...state.syncQueue, { type: 'UPDATE', payload: updatedItem }]
          };
        }

        const newItem = {
          id: generateId(),
          list_id: state.listId,
          name,
          quantity,
          checked: false,
          checked_at: null,
          zone: 'Kasse / Unbekannt', // default fallback
          raw_api_data: null
        };

        return {
          items: [...state.items, newItem],
          syncQueue: [...state.syncQueue, { type: 'ADD', payload: newItem }]
        };
      }),

      toggleItem: (id) => set((state) => {
        const updatedItems = state.items.map(item => {
          if (item.id === id) {
            const checked = !item.checked;
            return {
              ...item,
              checked,
              checked_at: checked ? new Date().toISOString() : null
            };
          }
          return item;
        });

        const toggledItem = updatedItems.find(i => i.id === id);

        return {
          items: updatedItems,
          syncQueue: [...state.syncQueue, { type: 'UPDATE', payload: toggledItem }]
        };
      }),

      deleteItem: (id) => set((state) => ({
        items: state.items.filter(i => i.id !== id),
        syncQueue: [...state.syncQueue, { type: 'DELETE', payload: { id } }]
      })),

      resetList: async () => {
        const { listId } = get();
        if (!listId) return;

        try {
          // Send request to server to delete all items for this list
          await api.delete(`/lists/${listId}/items`);

          // Clear local state
          set({
            items: [],
            syncQueue: [],
          });
        } catch (error) {
          console.error("Failed to reset list:", error);
        }
      },

      hardResetList: async () => {
        const { listId } = get();
        if (!listId) return;

        try {
          await api.delete(`/lists/${listId}/all`);

          set({
            items: [],
            syncQueue: [],
            zones: ['Eingang / Obst & Gemüse', 'Kühlregal', 'Tiefkühl', 'Getränke', 'Kasse / Unbekannt'],
            settings: {
              ollamaModel: 'qwen:30b',
              ollamaUrl: '',
            }
          });
        } catch (error) {
          console.error("Failed to hard reset list:", error);
        }
      },

      addTestData: () => set((state) => {
        const now = new Date();
        const past = new Date(now.getTime() - 1000 * 60 * 60 * 24); // 1 day ago

        const testItems = [
          { name: 'Äpfel', quantity: '1kg', checked: false },
          { name: 'Milch', quantity: '2L', checked: false },
          { name: 'Pizza', quantity: '2x', checked: false },
          { name: 'Brot', quantity: '1 Laib', checked: false },
          { name: 'Eier', quantity: '10 Stück', checked: false },
          { name: 'Käse', quantity: '200g', checked: false },
          { name: 'Bananen', quantity: '1 Staude', checked: false },
          { name: 'Tomaten', quantity: '500g', checked: false },
          { name: 'Nudeln', quantity: '500g', checked: false },
          { name: 'Tomatensoße', quantity: '1 Glas', checked: false },
          { name: 'Wasser', quantity: '1 Kasten', checked: true, checked_at: new Date(past.getTime() + 1000).toISOString(), zone: 'Getränke' },
          { name: 'Orangensaft', quantity: '1L', checked: true, checked_at: new Date(past.getTime() + 2000).toISOString(), zone: 'Getränke' },
          { name: 'Butter', quantity: '1 Stück', checked: true, checked_at: new Date(past.getTime() + 50000).toISOString(), zone: 'Kühlregal' },
          { name: 'Joghurt', quantity: '4 Becher', checked: true, checked_at: new Date(past.getTime() + 55000).toISOString(), zone: 'Kühlregal' },
          { name: 'Schokolade', quantity: '2 Tafeln', checked: true, checked_at: new Date(past.getTime() + 120000).toISOString(), zone: 'Kasse / Unbekannt' },
          { name: 'Toilettenpapier', quantity: '1 Packung', checked: true, checked_at: new Date(past.getTime() + 200000).toISOString(), zone: 'Kasse / Unbekannt' }
        ];

        const newItems = testItems.map(item => ({
          id: generateId(),
          list_id: state.listId,
          name: item.name,
          quantity: item.quantity,
          checked: item.checked,
          checked_at: item.checked_at || null,
          zone: item.zone || 'Kasse / Unbekannt',
          raw_api_data: null
        }));

        const syncQueueAdditions = newItems.map(item => ({ type: 'ADD', payload: item }));

        return {
          items: [...state.items, ...newItems],
          syncQueue: [...state.syncQueue, ...syncQueueAdditions]
        };
      }),

      // Sync with backend
      syncWithServer: async () => {
        const { listId, syncQueue } = get();
        if (!listId) return;

        try {
          if (syncQueue.length > 0) {
            const { data: syncData } = await api.post(`/lists/${listId}/sync`, { changes: syncQueue });
            // Remove sent items from queue.
            // Better strategy for production: keep items in queue that failed to sync, but for this MVP clearing is ok on success.
            set((state) => ({
              syncQueue: [],
              settings: syncData && syncData.settings ? { ...state.settings, ...syncData.settings } : state.settings
            }));
          }

          // Fetch latest state (which contains sorted zones)
          const { data } = await api.get(`/lists/${listId}/items`);
          if (data) {
             set((state) => ({
               items: data.items || [],
               zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : get().zones,
               settings: data.settings ? { ...state.settings, ...data.settings } : state.settings
             }));
          }
        } catch (error) {
          console.error("Sync failed, will retry later:", error);
        }
      },

      sortItems: async () => {
        const { listId, syncWithServer } = get();
        if (!listId) return;

        const currentItems = get().items;
        const itemsToSort = currentItems.filter(item => !item.checked && item.zone === 'Kasse / Unbekannt');

        if (itemsToSort.length === 0) return;

        set({ isSorting: true, sortProgress: 0, sortTotal: itemsToSort.length });

        try {
          // Push any pending additions first
          await syncWithServer();

          let sortedCount = 0;
          for (const item of itemsToSort) {
            try {
              const { data } = await api.post(`/lists/${listId}/sort-item`, { itemId: item.id });
              if (data && data.success) {
                 set((state) => ({
                   items: data.items || state.items,
                   zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : state.zones
                 }));
              }
            } catch (err) {
              console.error(`Sorting failed for item ${item.name}:`, err);
            }
            sortedCount++;
            set({ sortProgress: sortedCount });
          }
        } catch (error) {
          console.error("Sorting process failed:", error);
        } finally {
          set({ isSorting: false, sortProgress: 0, sortTotal: 0 });
        }
      },

      analyzeTrip: async () => {
        const { listId, syncWithServer } = get();
        if (!listId) return;

        set({ isAnalyzing: true });
        try {
          await syncWithServer();
          const { data } = await api.post(`/lists/${listId}/analyze`);
          if (data && data.success) {
            set((state) => ({
              settings: { ...state.settings, lastAnalysis: data.analysis }
            }));
          }
        } catch (error) {
          console.error("Analysis failed:", error);
        } finally {
          set({ isAnalyzing: false });
        }
      },
      
      optimizeTrip: async () => {
        const { listId, syncWithServer } = get();
        if (!listId) return;

        set({ isOptimizing: true });
        try {
          await syncWithServer();
          const { data } = await api.post(`/lists/${listId}/optimize`);
          if (data && data.success) {
            set({
              items: data.items || get().items,
              zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : get().zones
            });
            // Update settings log to inform user
            set((state) => ({
              settings: { ...state.settings, lastAnalysis: "Laufweg wurde erfolgreich optimiert! Neue Zonenreihenfolge gespeichert." }
            }));
          }
        } catch (error) {
          console.error("Optimization failed:", error);
        } finally {
          set({ isOptimizing: false });
        }
      },

      importFromNorish: async () => {
        const { listId, settings, syncWithServer, sortItems } = get();
        if (!listId || !settings.norishUrl || !settings.norishApiKey) return;

        set({ isImportingNorish: true });
        try {
          await syncWithServer();
          const { data } = await api.post(`/lists/${listId}/norish-import`, {
            url: settings.norishUrl,
            token: settings.norishApiKey
          });
          if (data && data.success) {
             set({
               items: data.items || get().items,
               zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : get().zones
             });
             sortItems();
          }
        } catch (error) {
          console.error("Norish import failed:", error);
          alert("Fehler beim Importieren aus Norish. Bitte URL und API Key überprüfen.");
        } finally {
          set({ isImportingNorish: false });
        }
      },

      importFromAlexa: async () => {
        const { listId, syncWithServer, sortItems } = get();
        if (!listId) return;

        set({ isImportingAlexa: true });
        try {
          await syncWithServer();
          const { data } = await api.post(`/lists/${listId}/alexa-import`);
          if (data && data.success) {
            set({
              items: data.items || get().items,
              zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : get().zones
            });
            sortItems();
          }
        } catch (error) {
          console.error("Alexa import failed:", error);
          if (error.response && error.response.status === 401) {
            alert("Alexa ist nicht verbunden oder der Token ist abgelaufen. Bitte erneut in den Einstellungen verbinden.");
          } else {
            alert("Fehler beim Importieren aus Alexa.");
          }
        } finally {
          set({ isImportingAlexa: false });
        }
      },

      disconnectAlexa: async () => {
        const { listId } = get();
        if (!listId) return;
        try {
          await api.delete(`/lists/${listId}/alexa-disconnect`);
        } catch (error) {
          console.error("Failed to disconnect Alexa:", error);
        }
      },

      fetchTrips: async () => {
        const { listId } = get();
        if (!listId) return { trips: [], knowledge: [] };
        try {
          const { data } = await api.get(`/lists/${listId}/trips`);
          return data;
        } catch (error) {
          console.error("Failed to fetch trips:", error);
          return { trips: [], knowledge: [] };
        }
      },

      deleteTrip: async (tripId, itemIds) => {
        const { listId } = get();
        if (!listId) return;
        try {
          await api.delete(`/lists/${listId}/trips`, {
             data: { tripId, itemIds }
          });
        } catch (error) {
          console.error("Failed to delete trip:", error);
        }
      },

      manageCategories: async () => {
        const { listId, syncWithServer } = get();
        if (!listId) return null;

        set({ isManagingCategories: true });
        try {
          await syncWithServer();
          const { data } = await api.post(`/lists/${listId}/manage-categories`);
          if (data && data.success) {
            set({
              items: data.items || get().items,
              zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : get().zones
            });
            return data;
          }
          return null;
        } catch (error) {
          console.error("Category management failed:", error);
          return null;
        } finally {
          set({ isManagingCategories: false });
        }
      },

      fetchSuggestions: async () => {
        const { listId } = get();
        if (!listId) return [];

        set({ isFetchingSuggestions: true });
        try {
          const { data } = await api.post(`/lists/${listId}/suggestions`);
          if (data && data.success) {
            return data.suggestions || [];
          }
          return [];
        } catch (error) {
          console.error("Failed to fetch suggestions:", error);
          return [];
        } finally {
          set({ isFetchingSuggestions: false });
        }
      }
    }),
    {
      name: 'smart-shop-storage',
    }
  )
);
