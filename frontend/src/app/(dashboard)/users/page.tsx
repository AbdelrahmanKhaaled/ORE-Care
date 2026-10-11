import { UsersView } from "@/features/users/components/users-view";
import { tabFromParam } from "@/features/users/utils/user-status";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  return <UsersView initialTab={tabFromParam(tab)} />;
}
