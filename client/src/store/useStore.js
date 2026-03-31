import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '../api';

const generateId = () => Math.random().toString(36).substring(2, 9);

export const useStore = create(
  persist(
    (set, get) => ({
      listId: null,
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
      isImportingNorish: false,

      setListId: (id) => set({ listId: id }),

      setSettings: (newSettings) => set((state) => ({
        settings: { ...state.settings, ...newSettings }
      })),

      addItem: (name, quantity = '') => set((state) => {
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

      addTestData: () => set((state) => {
        const testItems = [
          { name: 'Äpfel', quantity: '1kg' },
          { name: 'Milch', quantity: '2L' },
          { name: 'Pizza', quantity: '2x' },
          { name: 'Brot', quantity: '1 Laib' },
          { name: 'Eier', quantity: '10 Stück' }
        ];

        const newItems = testItems.map(item => ({
          id: generateId(),
          list_id: state.listId,
          name: item.name,
          quantity: item.quantity,
          checked: false,
          checked_at: null,
          zone: 'Kasse / Unbekannt',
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
            await api.post(`/lists/${listId}/sync`, { changes: syncQueue });
            // Remove sent items from queue.
            // Better strategy for production: keep items in queue that failed to sync, but for this MVP clearing is ok on success.
            set({ syncQueue: [] });
          }

          // Fetch latest state (which contains sorted zones)
          const { data } = await api.get(`/lists/${listId}/items`);
          if (data) {
             set({
               items: data.items || [],
               zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : get().zones
             });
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
             if (data.addedCount > 0) {
                 sortItems();
             }
          }
        } catch (error) {
          console.error("Norish import failed:", error);
          alert("Fehler beim Importieren aus Norish. Bitte URL und API Key überprüfen.");
        } finally {
          set({ isImportingNorish: false });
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
      }
    }),
    {
      name: 'smart-shop-storage',
    }
  )
);
