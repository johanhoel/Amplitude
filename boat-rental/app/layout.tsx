import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Luxury Boat Rentals | Unforgettable Sea Experiences",
  description: "Premium yacht and boat rentals for the most discerning travelers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased scroll-smooth`}
    >
      <body className="min-h-full flex flex-col bg-black text-white">
        <nav className="fixed top-0 w-full bg-black/90 backdrop-blur-md border-b border-yellow-700/20 z-50">
          <div className="max-w-7xl mx-auto px-6 py-4 flex justify-between items-center">
            <div className="text-2xl font-serif font-bold tracking-wider">
              <span className="text-yellow-600">LUXURY</span> SEAS
            </div>
            <div className="flex gap-8 items-center text-sm">
              <a href="/" className="hover:text-yellow-600 transition">Home</a>
              <a href="/yachts" className="hover:text-yellow-600 transition">Yachts</a>
              <a href="/contact" className="hover:text-yellow-600 transition">Contact</a>
              <a href="/admin" className="text-xs px-3 py-1 border border-yellow-700/50 hover:bg-yellow-600/10 transition">Admin</a>
            </div>
          </div>
        </nav>
        <main className="pt-20 flex-grow">{children}</main>
        <footer className="bg-black/50 border-t border-yellow-700/20 mt-20">
          <div className="max-w-7xl mx-auto px-6 py-12 text-center text-gray-500">
            <p>&copy; 2026 Luxury Seas. All rights reserved.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
