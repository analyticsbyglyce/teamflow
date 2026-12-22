import { Suspense } from "react";
import { getContext, getVisibleSupervisors } from "@/lib/data";
import { AppProvider } from "@/components/app-context";
import { Header } from "@/components/header";
import { MobileNav, Sidebar } from "@/components/sidebar";
import { RealtimeRefresh } from "@/components/realtime";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { me, org, people, categories } = await getContext();
  const supervisors = await getVisibleSupervisors();
  return (
    <AppProvider value={{ me, org, people, categories, supervisors }}>
      <div className="flex min-h-screen">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Suspense>
            <Header />
          </Suspense>
          <main className="flex-1 p-4 pb-20 md:p-6">{children}</main>
        </div>
      </div>
      <MobileNav />
      <RealtimeRefresh />
    </AppProvider>
  );
}
