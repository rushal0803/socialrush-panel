"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { LazyMotion, domAnimation, MotionConfig } from "framer-motion";
import WebVitalsReporter from "@/components/analytics/WebVitalsReporter";
import { CurrencyProvider } from "@/lib/currency/use-currency";
import type { Currency, CurrencyRates } from "@/lib/currency";

export default function ClientProviders({ children, initialCurrency, rates }: { children: ReactNode; initialCurrency?: Currency; rates?: CurrencyRates }) {
  const pathname = usePathname();
  if ((pathname === "/creator-studio-preview" || pathname === "/growth-copilot-preview" || pathname === "/subscription-preview" || pathname === "/agency-preview" || pathname === "/revenue-preview")) return <>{children}</>;
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <CurrencyProvider initialCurrency={initialCurrency} rates={rates}>
          {children}
          <WebVitalsReporter />
        </CurrencyProvider>
      </LazyMotion>
    </MotionConfig>
  );
}
