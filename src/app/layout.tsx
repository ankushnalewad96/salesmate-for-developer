import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Seller Analytics",
  description: "Sales, advertising and profit analytics for Amazon, Flipkart and Meesho sellers",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
