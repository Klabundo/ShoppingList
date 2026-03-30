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
      isAnalyzing: false,
      isOptimizing: false,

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

        set({ isSorting: true });
        try {
          // Push any pending additions first
          await syncWithServer();

          const { data } = await api.post(`/lists/${listId}/sort`);
          if (data && data.success) {
            set((state) => ({
              items: data.items || state.items,
              zones: data.zones && data.zones.length > 0 ? data.zones.map(z => z.zone_name) : state.zones
            }));
          }
        } catch (error) {
          console.error("Sorting failed:", error);
        } finally {
          set({ isSorting: false });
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
      }
    }),
    {
      name: 'smart-shop-storage',
    }
  )
);
