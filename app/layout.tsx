import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Nav } from "@/components/nav";

export const metadata = { title: "R.N. Chemicals | R.N. Enterprises, Jaipur", description: "Housekeeping and chemical supplies in Jaipur. Request a quote." };
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" as const };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><body><Providers><Nav />
    <main className="mx-auto max-w-6xl px-5 pt-10 pb-32">{children}</main></Providers></body></html>;
}
