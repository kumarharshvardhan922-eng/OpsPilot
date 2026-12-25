"use client";

import { MotionConfig } from "motion/react";
import { AuthProvider } from "@/components/AuthProvider";
import { ThemeProvider } from "@/lib/theme";

export function ClientProviders({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <AuthProvider>{children}</AuthProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
