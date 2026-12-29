import type { Metadata } from "next";
import { headers, cookies } from "next/headers";
import { Inter, Playfair_Display } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import { ThemeProvider } from "@/lib/theme-context";
import { readTheme, THEME_COOKIE } from "@/lib/theme";
import { SESSION_STATE_HEADER, USER_HEADER, decodeUser } from "@/lib/session-header";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

export const metadata: Metadata = {
  // No title here: each shell (TopNav, AuthShell, the admin layout) renders its own <title>,
  // and one set here would be written over it.
  description: "Transform raw jewellery photos into ultra-premium AI visuals.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Set by the proxy: who this is, or who it was last time ("unverified"),
  // so the app can render signed-in on first paint.
  const requestHeaders = await headers();
  const initialUser = decodeUser(requestHeaders.get(USER_HEADER));
  // The proxy couldn't reach the backend to check: the app opens saying it's
  // reconnecting, rather than blank, while it keeps trying from the browser.
  const sessionState = requestHeaders.get(SESSION_STATE_HEADER);

  // The theme lives in a cookie rather than localStorage so the server can
  // stamp it onto <html> directly — no inline script, no flash of the default.
  const theme = readTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="en" data-theme={theme} className={`${inter.variable} ${playfair.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-void text-cream font-sans">
        <ThemeProvider initialTheme={theme}>
          <AuthProvider initialUser={initialUser} initialUnreachable={sessionState === "unreachable"} initialUnverified={sessionState === "unverified"}>
            {children}
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
