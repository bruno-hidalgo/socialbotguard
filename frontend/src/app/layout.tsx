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
    <html lang="es" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-zinc-50 text-zinc-900 antialiased transition-colors duration-200 dark:bg-zinc-950 dark:text-zinc-100">
        {children}
      </body>
    </html>
  );
}
