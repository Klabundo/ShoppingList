import React, { useState } from 'react';
import { Calendar, Trash2 } from 'lucide-react';

export default function TripItem({ trip, handleDeleteTrip }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex flex-col p-4 bg-gray-50 dark:bg-black/30 rounded-2xl border border-gray-100 dark:border-gray-800 transition-all cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-900" onClick={() => setExpanded(!expanded)}>
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Calendar size={14} className="text-gray-400" />
            <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
              {new Date(trip.date).toLocaleDateString()}
            </span>
          </div>
          <span className="text-xs text-gray-500 dark:text-gray-400">{trip.itemCount} Artikel</span>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); handleDeleteTrip(trip.tripId, trip.itemIds); }}
          className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors"
          title="Diesen Einkauf löschen (z.B. falscher Supermarkt)"
        >
          <Trash2 size={18} />
        </button>
      </div>
      {expanded && trip.items && (
        <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 space-y-2">
          {trip.items.map((item, index) => {
             let deltaStr = "Start";
             if (index > 0) {
               const prevTime = new Date(trip.items[index-1].checked_at).getTime();
               const currTime = new Date(item.checked_at).getTime();
               const diffSecs = Math.round((currTime - prevTime) / 1000);
               if (diffSecs < 60) deltaStr = `+${diffSecs}s`;
               else {
                 const mins = Math.floor(diffSecs / 60);
                 const secs = diffSecs % 60;
                 deltaStr = `+${mins}m ${secs}s`;
               }
             }
             return (
               <div key={item.id} className="flex justify-between items-center text-xs">
                 <span className="text-gray-700 dark:text-gray-300 truncate max-w-[150px]">{item.name}</span>
                 <div className="flex gap-3 text-gray-500 dark:text-gray-400 font-mono">
                   <span>{new Date(item.checked_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', second:'2-digit'})}</span>
                   <span className="text-indigo-500 dark:text-indigo-400 w-16 text-right">{deltaStr}</span>
                 </div>
               </div>
             );
          })}
        </div>
      )}
    </div>
  );
}
