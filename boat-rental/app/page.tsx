export default function Home() {
  return (
    <div>
      <section className="hero-gradient min-h-screen relative flex items-center justify-center overflow-hidden">
        <div className="absolute inset-0 opacity-20">
          <div className="absolute top-20 left-10 w-72 h-72 bg-yellow-600 rounded-full mix-blend-screen filter blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-72 h-72 bg-blue-600 rounded-full mix-blend-screen filter blur-3xl animate-pulse" style={{ animationDelay: '2s' }}></div>
        </div>

        <div className="relative z-10 text-center max-w-4xl px-6">
          <h1 className="text-7xl md:text-8xl font-serif font-bold mb-6 leading-tight">
            Experience <span className="text-gold">Luxury</span> at Sea
          </h1>
          <p className="text-xl md:text-2xl text-gray-300 mb-12 font-light">
            Charter the world's most exclusive superyachts for unforgettable moments
          </p>
          <div className="flex gap-6 justify-center flex-wrap">
            <a href="/yachts" className="px-8 py-3 bg-gold text-black font-semibold hover:bg-yellow-500 transition">
              Explore Our Fleet
            </a>
            <a href="/contact" className="px-8 py-3 border border-gold text-gold hover:bg-gold/10 transition">
              Request Inquiry
            </a>
          </div>
        </div>
      </section>

      <section className="py-20 bg-gradient-to-b from-black to-gray-950">
        <div className="max-w-6xl mx-auto px-6">
          <h2 className="text-5xl font-serif text-center mb-16">Why Choose Luxury Seas</h2>

          <div className="grid md:grid-cols-3 gap-8">
            {[
              {
                title: "Curated Selection",
                desc: "Handpicked superyachts meeting the highest luxury standards"
              },
              {
                title: "Expert Crew",
                desc: "Professional staff with decades of hospitality experience"
              },
              {
                title: "Personalized Service",
                desc: "Bespoke itineraries tailored to your desires"
              }
            ].map((item, i) => (
              <div key={i} className="luxury-card p-8 rounded-lg">
                <h3 className="text-2xl font-serif mb-4 text-gold">{item.title}</h3>
                <p className="text-gray-300">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20 bg-black">
        <div className="max-w-6xl mx-auto px-6 text-center">
          <h2 className="text-5xl font-serif mb-6">Exclusive Mediterranean Routes</h2>
          <p className="text-gray-400 mb-12 max-w-2xl mx-auto">
            From the Greek Islands to the French Riviera, discover hidden coves and world-class destinations
          </p>
          <a href="/yachts" className="inline-block px-8 py-3 bg-gold text-black font-semibold hover:bg-yellow-500 transition">
            View Available Yachts
          </a>
        </div>
      </section>
    </div>
  );
}
