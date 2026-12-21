import SideNav from "../side-nav";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <div className="app">
    <SideNav />
    <main className="main">{children}</main>
  </div>;
}
