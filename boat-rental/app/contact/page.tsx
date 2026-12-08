'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';

const contactSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  phone: z.string().min(10, 'Phone number must be valid'),
  boat: z.string().min(1, 'Please select a yacht'),
  date: z.string().min(1, 'Please select dates'),
  guests: z.string().min(1, 'Number of guests required'),
  message: z.string().min(10, 'Message must be at least 10 characters'),
  budget: z.string().optional(),
});

type ContactFormData = z.infer<typeof contactSchema>;

export default function ContactPage() {
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<ContactFormData>({
    resolver: zodResolver(contactSchema),
  });

  const onSubmit = async (data: ContactFormData) => {
    setLoading(true);
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (response.ok) {
        setSubmitted(true);
        reset();
        setTimeout(() => setSubmitted(false), 5000);
      }
    } catch (error) {
      console.error('Error submitting form:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <section className="py-20 bg-gradient-to-b from-gray-950 to-black">
        <div className="max-w-4xl mx-auto px-6">
          <h1 className="text-6xl font-serif text-center mb-6">Get In Touch</h1>
          <p className="text-center text-gray-400 text-lg">Let us help you plan your luxury yacht experience</p>
        </div>
      </section>

      <section className="py-20 bg-black">
        <div className="max-w-2xl mx-auto px-6">
          {submitted && (
            <div className="mb-8 p-6 bg-green-500/20 border border-green-500/50 rounded-lg text-green-200">
              <h3 className="font-semibold mb-2">Thank You!</h3>
              <p>Your inquiry has been received. Our team will contact you within 24 hours.</p>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold mb-2">Full Name *</label>
                <input
                  {...register('name')}
                  type="text"
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                  placeholder="Your name"
                />
                {errors.name && <p className="text-red-400 text-sm mt-1">{errors.name.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2">Email *</label>
                <input
                  {...register('email')}
                  type="email"
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                  placeholder="your@email.com"
                />
                {errors.email && <p className="text-red-400 text-sm mt-1">{errors.email.message}</p>}
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold mb-2">Phone Number *</label>
                <input
                  {...register('phone')}
                  type="tel"
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                  placeholder="+1 (555) 000-0000"
                />
                {errors.phone && <p className="text-red-400 text-sm mt-1">{errors.phone.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2">Preferred Yacht *</label>
                <select
                  {...register('boat')}
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                >
                  <option value="">Select a yacht</option>
                  <option value="Azzura Pearl">Azzura Pearl</option>
                  <option value="Stella Maris">Stella Maris</option>
                  <option value="Serenity">Serenity</option>
                  <option value="Other">Other / Undecided</option>
                </select>
                {errors.boat && <p className="text-red-400 text-sm mt-1">{errors.boat.message}</p>}
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              <div>
                <label className="block text-sm font-semibold mb-2">Desired Dates *</label>
                <input
                  {...register('date')}
                  type="text"
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                  placeholder="e.g., June 15-22, 2026"
                />
                {errors.date && <p className="text-red-400 text-sm mt-1">{errors.date.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2">Number of Guests *</label>
                <input
                  {...register('guests')}
                  type="number"
                  min="1"
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                  placeholder="e.g., 8"
                />
                {errors.guests && <p className="text-red-400 text-sm mt-1">{errors.guests.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2">Budget (Optional)</label>
                <select
                  {...register('budget')}
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                >
                  <option value="">Select range</option>
                  <option value="under-50k">Under $50,000</option>
                  <option value="50k-100k">$50,000 - $100,000</option>
                  <option value="100k-250k">$100,000 - $250,000</option>
                  <option value="250k+">$250,000+</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-2">Message *</label>
              <textarea
                {...register('message')}
                rows={6}
                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded focus:border-gold focus:outline-none transition"
                placeholder="Tell us about your ideal charter experience..."
              />
              {errors.message && <p className="text-red-400 text-sm mt-1">{errors.message.message}</p>}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full px-8 py-4 bg-gold text-black font-semibold hover:bg-yellow-500 transition disabled:opacity-50 rounded"
            >
              {loading ? 'Sending...' : 'Submit Inquiry'}
            </button>
          </form>

          <div className="mt-16 pt-16 border-t border-gray-800">
            <div className="grid md:grid-cols-3 gap-8">
              <div>
                <h3 className="text-gold font-semibold mb-2">Email</h3>
                <p className="text-gray-400">info@luxuryseas.com</p>
              </div>
              <div>
                <h3 className="text-gold font-semibold mb-2">Phone</h3>
                <p className="text-gray-400">+1 (888) YACHTS-1</p>
              </div>
              <div>
                <h3 className="text-gold font-semibold mb-2">Hours</h3>
                <p className="text-gray-400">24/7 Concierge Service</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
