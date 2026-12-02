import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SocialBotGuard | Moderación en Tiempo Real",
  description:
    "Sistema multiplataforma de detección heurística de bots y spam en chats en vivo",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased selection:bg-emerald-500/30">
        {children}
      </body>
    </html>
  );
}
