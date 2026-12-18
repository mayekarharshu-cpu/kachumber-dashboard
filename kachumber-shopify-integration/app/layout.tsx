import "./globals.css";

export const metadata = {
  title: "Kachumber | Operations",
  description: "Kachumber order management dashboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
