import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Thorix Alpha // Secure Access Portal",
  description: "Log in to access your Thorix Alpha institutional trade rejection dashboard.",
};

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
