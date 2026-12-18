import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import AdminLayout from "@/app/components/admin/AdminLayout";
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Admin Portal');

export default async function Layout({ children }) {
  const session = await getServerSession(authOptions);

  // Redirect if not logged in or not an admin
  if (
    !session ||
    !["PLATFORM_ADMIN", "TEMP_ADMIN"].includes(session.user.role)
  ) {
    redirect("/");
  }

  return <AdminLayout user={session.user}>{children}</AdminLayout>;
}
