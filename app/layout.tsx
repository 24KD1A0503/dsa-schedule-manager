import './globals.css';
import type { Metadata, Viewport } from 'next';
import ErrorBoundary from '@/components/ErrorBoundary';
export const metadata: Metadata = { title: 'DSA Schedule Manager', description: 'Independent study tracker with a self-correcting schedule.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0a0c10' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><ErrorBoundary>{children}</ErrorBoundary></body></html>;
}
