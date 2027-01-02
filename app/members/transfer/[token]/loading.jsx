import { LogoLoading } from "@geiger/ui";

export default function Loading() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background">
      <LogoLoading size={72} label="Loading your ticket" />
    </div>
  );
}
