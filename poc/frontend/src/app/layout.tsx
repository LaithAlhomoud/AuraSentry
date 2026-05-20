import "./globals.css";

export const metadata = {
  title: "Aura Safety — PoC",
  description: "Forklift safety, pallet dwell, PPE gate checks",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="text-white">
        {children}
      </body>
    </html>
  );
}
