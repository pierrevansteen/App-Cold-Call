import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FLUGIA Appels",
  description: "Analyse et coaching de vos appels commerciaux par FLUGIA.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
