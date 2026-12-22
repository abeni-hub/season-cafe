import { Link } from 'react-router-dom';
import { ArrowRight, HeartHandshake, Scale, CakeSlice } from 'lucide-react';
import { Reveal, StaggerGroup, StaggerItem, Parallax } from '@/components/shared/Motion';

const aboutImage = 'https://images.unsplash.com/photo-1556910103-4c5fdd755233?auto=format&fit=crop&w=1200&q=80';
const ingredientsImage = 'https://images.unsplash.com/photo-1605478371361-1c0d9e3a3d3e?auto=format&fit=crop&w=1200&q=80';

export function AboutPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-20">
      <Reveal className="text-center mb-16">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-terra-500 mb-3">Our Story</p>
        <h1 className="font-display text-display-lg font-semibold text-charcoal text-balance leading-tight">
          Baking the seasons of life, one cake at a time.
        </h1>
      </Reveal>

      <div className="space-y-6 text-charcoal-soft leading-relaxed text-[16px]">
        <Reveal>
          <p className="font-display text-xl text-charcoal-soft leading-relaxed">
            SEASONS CAKE is an artisan bakery built around a simple belief: the cakes people remember are the ones
            made with patience and honest ingredients.
          </p>
        </Reveal>
        <Reveal delay={0.1}>
          <p>
            We focus on a small, deliberate menu — seven signature products — so that everything we bake, we bake
            exceptionally well. Our custard cakes, pastries and tarts are produced in small batches each morning,
            and when the day's batch is gone, it's gone. Freshness is not a marketing line here; it is the schedule.
          </p>
        </Reveal>
        <Reveal delay={0.15}>
          <p>
            Beyond the regular counter, our kitchen takes on work that asks for imagination: celebration cakes
            designed around a single person's story, dessert tables for corporate events, and reliable large-volume
            supply for organisations and government institutions. The same bakers, the same standards — simply more
            of it.
          </p>
        </Reveal>
      </div>

      <div className="my-16 rounded-2xl overflow-hidden shadow-lift aspect-[16/9]">
        <Parallax distance={40} className="w-full h-full">
          <img src={aboutImage} alt="Baking at the SEASONS CAKE kitchen" className="w-full h-full object-cover" loading="lazy" />
        </Parallax>
      </div>

      <StaggerGroup className="grid sm:grid-cols-3 gap-5">
        {[
          { icon: <CakeSlice className="w-5 h-5" />, title: 'Craft first', body: 'Every sponge is hand-finished. No assembly lines, no shortcuts.' },
          { icon: <HeartHandshake className="w-5 h-5" />, title: 'Relationships', body: 'We bake for repeat customers, families and institutions who trust us yearly.' },
          { icon: <Scale className="w-5 h-5" />, title: 'Fair & clear', body: 'Transparent quotations, clear deposits, no surprise charges.' },
        ].map((v) => (
          <StaggerItem key={v.title}>
            <div className="bg-white rounded-card border border-beige-200 p-7 shadow-soft h-full">
              <span className="w-11 h-11 rounded-full bg-green-50 text-green-700 flex items-center justify-center mb-4">{v.icon}</span>
              <h2 className="font-display text-lg font-semibold text-charcoal">{v.title}</h2>
              <p className="mt-2 text-sm text-charcoal-muted leading-relaxed">{v.body}</p>
            </div>
          </StaggerItem>
        ))}
      </StaggerGroup>

      <div className="mt-16 grid md:grid-cols-2 gap-12 items-center">
        <Reveal>
          <div className="rounded-2xl overflow-hidden shadow-lift aspect-square">
            <img src={ingredientsImage} alt="Fresh baking ingredients" className="w-full h-full object-cover" loading="lazy" />
          </div>
        </Reveal>
        <div>
          <Reveal>
            <h2 className="font-display text-2xl font-semibold text-charcoal">What goes in matters.</h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="mt-4 text-charcoal-soft leading-relaxed">
              We source flour from local mills, eggs and dairy from regional farms, and couverture chocolate from
              trusted importers. Every ingredient is weighed by hand — because the difference between good and
              exceptional lives in the details.
            </p>
          </Reveal>
        </div>
      </div>

      <Reveal delay={0.2} className="mt-16 bg-green-900 text-cream-100 rounded-2xl p-12 text-center">
        <h2 className="font-display text-2xl font-semibold">Come taste what we mean.</h2>
        <p className="mt-3 text-cream-200/80 text-sm max-w-md mx-auto">
          Visit the Café counter for today's batch, or browse the regulars and order ahead.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link to="/products" className="inline-flex items-center gap-2 bg-terra-500 hover:bg-terra-600 text-white rounded-full px-7 h-12 font-medium transition-all hover:shadow-lift group">
            Browse Products <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </Link>
          <Link to="/contact" className="inline-flex items-center gap-2 border border-cream-100/30 hover:bg-cream-100/10 rounded-full px-7 h-12 font-medium transition-colors">
            Contact Us
          </Link>
        </div>
      </Reveal>

      <p className="mt-10 text-xs text-charcoal-muted text-center">
        This story reflects the bakery's present practice. Detailed company history and credentials are shared
        on request.
      </p>
    </div>
  );
}
