'use client';

import { useState, useEffect } from 'react';

interface Boat {
  id: number;
  name: string;
  category: string;
  price: string;
  capacity: string;
  length: string;
  year: number;
  description: string;
  image: string;
  features: string[];
  tour3d: string;
}

export default function AdminPage() {
  const [boats, setBoats] = useState<Boat[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<Partial<Boat>>({});
  const [password, setPassword] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const ADMIN_PASSWORD = 'admin123'; // Change this in production!

  useEffect(() => {
    if (isAuthenticated) {
      fetch('/boats.json')
        .then(res => res.json())
        .then(data => setBoats(data.boats));
    }
  }, [isAuthenticated]);

  const handleLogin = () => {
    if (password === ADMIN_PASSWORD) {
      setIsAuthenticated(true);
      setPassword('');
    } else {
      alert('Invalid password');
    }
  };

  const handleEdit = (boat: Boat) => {
    setEditingId(boat.id);
    setFormData(boat);
  };

  const handleSave = async () => {
    if (!editingId) return;

    const updatedBoats = boats.map(boat =>
      boat.id === editingId ? { ...boat, ...formData } : boat
    );

    // Save to localStorage (in production, use database)
    localStorage.setItem('boats_data', JSON.stringify(updatedBoats));
    setBoats(updatedBoats);
    setEditingId(null);
    setFormData({});
    alert('Boat details updated successfully!');
  };

  const handleDelete = (id: number) => {
    if (confirm('Are you sure you want to delete this yacht?')) {
      const updatedBoats = boats.filter(boat => boat.id !== id);
      localStorage.setItem('boats_data', JSON.stringify(updatedBoats));
      setBoats(updatedBoats);
    }
  };

  const handleAddBoat = () => {
    const newId = Math.max(...boats.map(b => b.id), 0) + 1;
    setEditingId(newId);
    setFormData({
      id: newId,
      name: '',
      category: '',
      price: '',
      capacity: '',
      length: '',
      year: new Date().getFullYear(),
      description: '',
      image: '',
      features: [],
      tour3d: '',
    });
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black">
        <div className="luxury-card p-8 w-full max-w-md">
          <h2 className="text-3xl font-serif text-center mb-8">Admin Login</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-semibold mb-2">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleLogin()}
                className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                placeholder="Enter admin password"
              />
            </div>
            <button
              onClick={handleLogin}
              className="w-full px-4 py-2 bg-gold text-black font-semibold hover:bg-yellow-500 transition rounded"
            >
              Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <section className="py-12 bg-gradient-to-b from-gray-950 to-black">
        <div className="max-w-6xl mx-auto px-6 flex justify-between items-center">
          <h1 className="text-4xl font-serif">Admin Dashboard</h1>
          <button
            onClick={() => setIsAuthenticated(false)}
            className="px-4 py-2 border border-gold text-gold hover:bg-gold/10 transition rounded"
          >
            Logout
          </button>
        </div>
      </section>

      <section className="py-20 bg-black">
        <div className="max-w-6xl mx-auto px-6">
          <div className="mb-8 flex justify-between items-center">
            <h2 className="text-3xl font-serif">Manage Yachts</h2>
            {!editingId && (
              <button
                onClick={handleAddBoat}
                className="px-6 py-2 bg-gold text-black font-semibold hover:bg-yellow-500 transition rounded"
              >
                + Add New Yacht
              </button>
            )}
          </div>

          {editingId !== null ? (
            <div className="luxury-card p-8 rounded-lg mb-8">
              <h3 className="text-2xl font-serif mb-6">
                {editingId && boats.find(b => b.id === editingId) ? 'Edit' : 'Add'} Yacht
              </h3>

              <div className="space-y-6">
                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold mb-2">Name</label>
                    <input
                      type="text"
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-2">Category</label>
                    <input
                      type="text"
                      value={formData.category || ''}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold mb-2">Price</label>
                    <input
                      type="text"
                      value={formData.price || ''}
                      onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                      className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-2">Length</label>
                    <input
                      type="text"
                      value={formData.length || ''}
                      onChange={(e) => setFormData({ ...formData, length: e.target.value })}
                      className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-semibold mb-2">Capacity</label>
                    <input
                      type="text"
                      value={formData.capacity || ''}
                      onChange={(e) => setFormData({ ...formData, capacity: e.target.value })}
                      className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-2">Year</label>
                    <input
                      type="number"
                      value={formData.year || ''}
                      onChange={(e) => setFormData({ ...formData, year: parseInt(e.target.value) })}
                      className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-2">Description</label>
                  <textarea
                    value={formData.description || ''}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    rows={3}
                    className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-2">Image URL</label>
                  <input
                    type="text"
                    value={formData.image || ''}
                    onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    placeholder="https://..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-2">3D Tour URL (Optional - Matterport, etc.)</label>
                  <input
                    type="text"
                    value={formData.tour3d || ''}
                    onChange={(e) => setFormData({ ...formData, tour3d: e.target.value })}
                    className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                    placeholder="https://..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-2">Features (comma-separated)</label>
                  <textarea
                    value={(formData.features || []).join(', ')}
                    onChange={(e) => setFormData({ ...formData, features: e.target.value.split(',').map(f => f.trim()) })}
                    rows={2}
                    className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none"
                  />
                </div>

                <div className="flex gap-4">
                  <button
                    onClick={handleSave}
                    className="flex-1 px-6 py-2 bg-gold text-black font-semibold hover:bg-yellow-500 transition rounded"
                  >
                    Save Changes
                  </button>
                  <button
                    onClick={() => {
                      setEditingId(null);
                      setFormData({});
                    }}
                    className="flex-1 px-6 py-2 border border-gold text-gold hover:bg-gold/10 transition rounded"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          <div className="space-y-4">
            {boats.map((boat) => (
              <div key={boat.id} className="luxury-card p-6 rounded-lg flex justify-between items-center">
                <div>
                  <h3 className="text-xl font-serif mb-1">{boat.name}</h3>
                  <p className="text-gold text-sm">{boat.category} • {boat.price}</p>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={() => handleEdit(boat)}
                    className="px-4 py-2 bg-gold text-black font-semibold hover:bg-yellow-500 transition rounded text-sm"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => handleDelete(boat.id)}
                    className="px-4 py-2 border border-red-500 text-red-500 hover:bg-red-500/10 transition rounded text-sm"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
