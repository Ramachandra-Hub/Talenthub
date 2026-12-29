import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { Analytics } from '@vercel/analytics/next'
import './globals.css'
import GlobalBackButton from '@/components/global-back-button'
import AppSessionBar from '@/components/app-session-bar'
import CollegeSiteHeader from '@/components/college-site-header'
import { StudentSessionHeartbeat } from '@/components/student-session-heartbeat'
import { PlayAbortGuard } from '@/components/media/play-abort-guard'

const dmSans = localFont({
  src: [
    { path: './fonts/DMSans-latin.woff2', weight: '400', style: 'normal' },
    { path: './fonts/DMSans-latin.woff2', weight: '500', style: 'normal' },
    { path: './fonts/DMSans-latin.woff2', weight: '600', style: 'normal' },
    { path: './fonts/DMSans-latin.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-dm-sans',
  display: 'swap',
});
const geistMono = localFont({
  src: './fonts/GeistMono-latin.woff2',
  weight: '100 900',
  style: 'normal',
  variable: '--font-geist-mono',
});
const hubDisplay = localFont({
  src: [
    { path: './fonts/LibreBaskerville-Regular.woff2', weight: '400', style: 'normal' },
    { path: './fonts/LibreBaskerville-Bold.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-hub-display',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Ramachandra College — Training & Placement Department',
  description: 'Training & Placement Department — internal online assessment for Ramachandra College of Engineering.',
  icons: { icon: '/favicon.svg' },
  keywords: 'Ramachandra College, assessment, placement, aptitude, internal examination',
  openGraph: {
    title: 'Ramachandra College — Training & Placement Department',
    description: 'Training & Placement Department — internal online assessment for student skill evaluation',
    siteName: 'Ramachandra College',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${dmSans.variable} ${geistMono.variable} ${hubDisplay.variable}`}
    >
      <body
        className={`${dmSans.className} app-branded font-sans font-medium antialiased bg-background text-foreground min-h-dvh w-full min-w-0 overflow-x-clip`}
      >
        <PlayAbortGuard />
        <CollegeSiteHeader />
        <GlobalBackButton />
        <StudentSessionHeartbeat />
        <AppSessionBar />
        {children}
        {process.env.VERCEL === '1' && <Analytics />}
      </body>
    </html>
  )
}
