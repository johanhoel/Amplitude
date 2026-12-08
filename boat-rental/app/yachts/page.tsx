'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';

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

export default function YachtsPage() {
  const [boats, setBoats] = useState<Boat[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedBoat, setSelectedBoat] = useState<Boat | null>(null);

  useEffect(() => {
    fetch('/boats.json')
      .then(res => res.json())
      .then(data => {
        setBoats(data.boats);
        setLoading(false);
      });
  }, []);

  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading...</div>;

  return (
    <div>
      <section className="py-12 bg-gradient-to-b from-gray-950 to-black">
        <div className="max-w-6xl mx-auto px-6">
          <h1 className="text-6xl font-serif text-center mb-6">Our Fleet</h1>
          <p className="text-center text-gray-400 text-lg">Discover our collection of world-class superyachts</p>
        </div>
      </section>

      <section className="py-20 bg-black">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {boats.map((boat) => (
              <div key={boat.id} className="luxury-card rounded-lg overflow-hidden cursor-pointer group" onClick={() => setSelectedBoat(boat)}>
                <div className="relative h-64 overflow-hidden">
                  <img
                    src={boat.image}
                    alt={boat.name}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                  />
                  <div className="absolute top-4 right-4 bg-gold text-black px-3 py-1 rounded text-sm font-semibold">
                    {boat.price}
                  </div>
                </div>
                <div className="p-6">
                  <h3 className="text-2xl font-serif mb-2">{boat.name}</h3>
                  <p className="text-gold text-sm mb-4">{boat.category}</p>
                  <div className="flex justify-between text-gray-400 text-sm mb-4">
                    <span>Length: {boat.length}</span>
                    <span>Capacity: {boat.capacity}</span>
                  </div>
                  <p className="text-gray-300 text-sm line-clamp-2 mb-4">{boat.description}</p>
                  <button className="text-gold hover:text-yellow-500 transition text-sm font-semibold">
                    View Details →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {selectedBoat && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-6" onClick={() => setSelectedBoat(null)}>
          <div className="bg-black border border-gold/30 rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 flex justify-between items-center p-6 border-b border-gold/30 bg-black">
              <h2 className="text-3xl font-serif">{selectedBoat.name}</h2>
              <button onClick={() => setSelectedBoat(null)} className="text-2xl text-gold hover:text-yellow-500">×</button>
            </div>

            <div className="p-6">
              <img src={selectedBoat.image} alt={selectedBoat.name} className="w-full h-80 object-cover rounded-lg mb-6" />

              <div className="grid grid-cols-2 gap-6 mb-6">
                <div>
                  <p className="text-gold text-sm">Category</p>
                  <p className="text-xl">{selectedBoat.category}</p>
                </div>
                <div>
                  <p className="text-gold text-sm">Year</p>
                  <p className="text-xl">{selectedBoat.year}</p>
                </div>
                <div>
                  <p className="text-gold text-sm">Length</p>
                  <p className="text-xl">{selectedBoat.length}</p>
                </div>
                <div>
                  <p className="text-gold text-sm">Capacity</p>
                  <p className="text-xl">{selectedBoat.capacity}</p>
                </div>
              </div>

              <div className="mb-6">
                <h3 className="text-2xl font-serif mb-3">About</h3>
                <p className="text-gray-300">{selectedBoat.description}</p>
              </div>

              <div className="mb-6">
                <h3 className="text-2xl font-serif mb-3">Features</h3>
                <div className="grid grid-cols-2 gap-3">
                  {selectedBoat.features.map((feature, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="text-gold">✓</span>
                      <span>{feature}</span>
                    </div>
                  ))}
                </div>
              </div>

              {selectedBoat.tour3d && (
                <div className="mb-6">
                  <h3 className="text-2xl font-serif mb-3">Virtual Tour</h3>
                  <iframe src={selectedBoat.tour3d} width="100%" height="400" className="rounded-lg" title="3D Tour"></iframe>
                </div>
              )}

              <div className="flex gap-4">
                <a href="/contact" className="flex-1 px-6 py-3 bg-gold text-black font-semibold hover:bg-yellow-500 transition text-center rounded">
                  Request Booking
                </a>
                <button onClick={() => setSelectedBoat(null)} className="flex-1 px-6 py-3 border border-gold text-gold hover:bg-gold/10 transition rounded">
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
