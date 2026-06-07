import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Thorix Alpha // Institutional Trade Rejection Console',
  description: 'Thorix Alpha is an Institutional Trade Rejection Engine & SMC HUD built for Deriv Synthetic Indices.',
};

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
