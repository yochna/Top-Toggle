import React from "react";
import { Hero } from "@/components/landing/Hero";
import { TrustBadges } from "@/components/landing/TrustBadges";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { ServicesSection } from "@/components/landing/ServicesSection";
import { SocietyChecker } from "@/components/landing/SocietyChecker";
import { RateCard } from "@/components/landing/RateCard";
import { EstimateCalculator } from "@/components/landing/EstimateCalculator";
import { SnapEstimateCTA } from "@/components/landing/SnapEstimateCTA";
import { RecentRepairsFeed } from "@/components/landing/RecentRepairsFeed";
import { ComparisonTable } from "@/components/landing/ComparisonTable";
import { BookingForm } from "@/components/landing/BookingForm";
import { FAQSection } from "@/components/landing/FAQSection";
import { FloatingWhatsAppCTA } from "@/components/landing/FloatingWhatsAppCTA";
import { SocietyEmpanelSection } from "@/components/landing/SocietyEmpanelSection";

export default function HomePage() {
  return (
    <div className="flex flex-col min-h-screen relative">
      <Hero />
      <TrustBadges />
      <HowItWorks />
      <ServicesSection />
      <SocietyEmpanelSection />
      <SocietyChecker />
      <RateCard />
      <EstimateCalculator />
      <SnapEstimateCTA />
      <RecentRepairsFeed />
      <ComparisonTable />
      <BookingForm />
      <FAQSection />
      <FloatingWhatsAppCTA />
    </div>
  );
}
