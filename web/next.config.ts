import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Documents de la base de connaissances WhatsApp (PDF, Word) envoyés par formulaire : 4 Mo maximum
  // (la limite des fonctions Vercel est de 4,5 Mo par requête).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  // Bibliothèques d'extraction de texte chargées telles quelles côté serveur
  serverExternalPackages: ["unpdf", "mammoth"],
};

export default nextConfig;
