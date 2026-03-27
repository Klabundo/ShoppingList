import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '../store/useStore';
import { Plus, Check, Trash2, Settings } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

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
    <div className="relative overflow-hidden rounded-lg mb-2">
      {/* Background Delete Button (revealed on swipe) */}
      <div className="absolute inset-y-0 right-0 w-24 bg-red-500 rounded-lg flex items-center justify-end pr-4 text-white">
        <Trash2 size={20} />
      </div>

      {/* Foreground List Item */}
      <div
        ref={itemRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: startX === null ? 'transform 0.2s ease-out' : 'none'
        }}
        className={`flex items-center justify-between p-3 rounded-lg shadow-sm border border-gray-100 ${item.checked ? 'bg-gray-100' : 'bg-white'}`}
      >
        <div className="flex items-center gap-3 flex-1" onClick={() => toggleItem(item.id)}>
          <div className={`w-6 h-6 rounded-full flex items-center justify-center ${item.checked ? 'bg-green-500 text-white' : 'border-2 border-gray-300'}`}>
            {item.checked && <Check size={14} />}
          </div>
          <span className={`text-lg ${item.checked ? 'text-gray-500 line-through' : 'text-gray-800'}`}>
            {item.name} {item.quantity && <span className="text-sm text-gray-500 ml-1">({item.quantity})</span>}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function ListPage() {
  const { items, addItem, toggleItem, deleteItem, zones, syncWithServer } = useStore();
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    syncWithServer();
    const interval = setInterval(syncWithServer, 10000); // Sync every 10s if online
    return () => clearInterval(interval);
  }, [syncWithServer]);

  const handleAdd = (e) => {
    e.preventDefault();
    if (newItemName.trim()) {
      addItem(newItemName, newItemQty);
      setNewItemName('');
      setNewItemQty('');
    }
  };

  const groupedItems = zones.reduce((acc, zone) => {
    acc[zone] = items.filter(item => item.zone === zone && !item.checked);
    return acc;
  }, {});

  const doneItems = items.filter(item => item.checked);
  const progress = items.length === 0 ? 0 : Math.round((doneItems.length / items.length) * 100);

  return (
    <div className="max-w-md mx-auto bg-gray-50 min-h-screen pb-20 overflow-x-hidden">
      {/* Header */}
      <header className="bg-white p-4 shadow-sm sticky top-0 z-10 flex justify-between items-center">
        <div>
          <h1 className="text-xl font-bold text-gray-800">Smart Shop</h1>
          <p className="text-xs text-gray-500">{doneItems.length} von {items.length} erledigt</p>
        </div>
        <button onClick={() => navigate('/settings')} className="p-2 text-gray-600 rounded-full hover:bg-gray-100">
          <Settings size={20} />
        </button>
      </header>

      {/* Progress bar */}
      <div className="h-1 w-full bg-gray-200">
        <div className="h-1 bg-green-500 transition-all duration-300" style={{ width: `${progress}%` }}></div>
      </div>

      {/* Input */}
      <form onSubmit={handleAdd} className="p-4 bg-white mb-4 shadow-sm flex gap-2">
        <input
          type="text"
          placeholder="z.B. 2x Milch 1L"
          className="flex-1 border p-3 rounded-lg text-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
        />
        <button type="submit" className="bg-blue-600 text-white p-3 rounded-lg flex items-center justify-center">
          <Plus size={24} />
        </button>
      </form>

      {/* List by zones */}
      <div className="px-4 pb-4">
        {zones.map(zone => {
          if (groupedItems[zone] && groupedItems[zone].length > 0) {
            return (
              <div key={zone} className="mb-6">
                <h2 className="font-semibold text-gray-700 border-b border-gray-200 pb-1 mb-3 uppercase tracking-wider text-xs">{zone}</h2>
                <div className="space-y-1">
                  {groupedItems[zone].map(item => (
                    <SwipeableItem key={item.id} item={item} toggleItem={toggleItem} deleteItem={deleteItem} />
                  ))}
                </div>
              </div>
            );
          }
          return null;
        })}

        {/* Done Section */}
        {doneItems.length > 0 && (
          <div className="mt-8 opacity-60">
            <h2 className="font-semibold text-gray-500 border-b border-gray-200 pb-1 mb-3 uppercase tracking-wider text-xs">Erledigt</h2>
            <div className="space-y-1">
              {doneItems.map(item => (
                <SwipeableItem key={item.id} item={item} toggleItem={toggleItem} deleteItem={deleteItem} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
