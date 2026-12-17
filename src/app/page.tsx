import React from "react";
import { Hero } from "@/components/landing/Hero";
import { TrustBadges } from "@/components/landing/TrustBadges";
import { ServicesSection } from "@/components/landing/ServicesSection";
import { RateCard } from "@/components/landing/RateCard";
import { BookingForm } from "@/components/landing/BookingForm";
import { FAQSection } from "@/components/landing/FAQSection";

/**
 * Short landing page: what we fix -> prices -> book -> questions.
 * One primary CTA ("Book a visit") is used throughout. WhatsApp is backup only.
 */
export default function HomePage() {
  return (
    <div className="flex flex-col min-h-screen relative">
      <div id="what-we-fix">
        <Hero />
        <TrustBadges />
        <ServicesSection />
      </div>

      <div id="prices">
        <RateCard />
      </div>

      <div id="book">
        <BookingForm />
      </div>

      <div id="questions">
        <FAQSection />
      </div>
    </div>
  );
}
